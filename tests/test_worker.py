"""
tests/test_worker.py
------------------
PURPOSE: Tests for the job handlers — the actual work each job type
         performs (send_email / process_csv / resize_image) — independent
         of the queue/database plumbing around them.

WHY NO POSTGRES/REDIS HERE: worker/worker.py's main loop is thin
orchestration glue (BLMOVE -> call a handler -> write status) that is best
proven correct by the integration tests in tests/test_api.py (which
exercise the full pipeline end-to-end through a live stack). This file
instead unit-tests the handlers directly: CSV and image handlers with real
files on disk, the email handler with a fake SMTP server so that running
the tests never sends mail.
"""

import os
import smtplib

import pandas as pd
import pytest
from PIL import Image

from worker.job_handlers import email_handler
from worker.job_handlers.csv_handler import handle_process_csv
from worker.job_handlers.email_handler import handle_send_email
from worker.job_handlers.image_handler import handle_resize_image


# ============================================================================
# CSV HANDLER TESTS
# ============================================================================

class TestCsvHandler:
    def test_removes_duplicate_rows_and_reports_stats(self, tmp_path, monkeypatch):
        # Run inside a temp directory so the handler's relative
        # "processed/" output path doesn't pollute the real repo.
        monkeypatch.chdir(tmp_path)

        # Build a small CSV with 2 exact-duplicate rows out of 5.
        df = pd.DataFrame(
            {
                "name": ["Alice", "Bob", "Alice", "Carol", "Bob"],
                "email": ["a@x.com", "b@x.com", "a@x.com", "c@x.com", "b@x.com"],
            }
        )
        input_path = tmp_path / "sample.csv"
        df.to_csv(input_path, index=False)

        result = handle_process_csv({"file_path": str(input_path)})

        assert result["original_rows"] == 5
        assert result["duplicate_rows"] == 2
        assert result["cleaned_rows"] == 3
        assert result["columns"] == ["name", "email"]
        assert os.path.exists(result["output_file"])

        # The cleaned file on disk should actually have the deduplicated
        # row count, not just the value reported in the returned stats.
        cleaned = pd.read_csv(result["output_file"])
        assert len(cleaned) == 3

    def test_missing_file_raises_file_not_found(self, tmp_path, monkeypatch):
        monkeypatch.chdir(tmp_path)
        with pytest.raises(FileNotFoundError):
            handle_process_csv({"file_path": "does/not/exist.csv"})


# ============================================================================
# IMAGE HANDLER TESTS
# ============================================================================

class TestImageHandler:
    def test_creates_one_resized_copy_per_requested_size(self, tmp_path, monkeypatch):
        monkeypatch.chdir(tmp_path)

        # A tiny real image is enough to exercise Pillow's actual resize
        # logic — no need for a large fixture file.
        source_path = tmp_path / "photo.png"
        Image.new("RGB", (1920, 1080), color="blue").save(source_path)

        sizes = [[800, 600], [400, 300], [100, 100]]
        result = handle_resize_image({"image_path": str(source_path), "sizes": sizes})

        assert result["original_size"] == [1920, 1080]
        assert len(result["output_files"]) == 3

        for entry in result["output_files"]:
            assert os.path.exists(entry["path"])
            # thumbnail() preserves aspect ratio, so the saved file's
            # actual dimensions fit WITHIN the requested box but won't
            # necessarily match it exactly — just confirm it's no larger.
            with Image.open(entry["path"]) as saved:
                assert saved.size[0] <= entry["size"][0]
                assert saved.size[1] <= entry["size"][1]

    def test_missing_file_raises_file_not_found(self, tmp_path, monkeypatch):
        monkeypatch.chdir(tmp_path)
        with pytest.raises(FileNotFoundError):
            handle_resize_image({"image_path": "does/not/exist.jpg", "sizes": [[100, 100]]})


# ============================================================================
# EMAIL HANDLER TESTS
# ============================================================================

PAYLOAD = {"to": "someone@example.com", "subject": "Hi", "body": "Hello"}


class FakeSMTP:
    """
    Stands in for smtplib.SMTP and records what the handler does, so these
    tests can never send a real email, whatever credentials are in the
    environment. `refuse_login` imitates Gmail rejecting the password.
    """

    calls: list = []
    refuse_login = False

    def __init__(self, host, port, timeout):
        self.calls.append(("connect", host, port))

    def __enter__(self):
        return self

    def __exit__(self, *exc_info):
        return False

    def starttls(self):
        self.calls.append(("starttls",))

    def login(self, user, password):
        self.calls.append(("login", user, password))
        if self.refuse_login:
            raise smtplib.SMTPAuthenticationError(535, b"bad credentials")

    def send_message(self, message):
        self.calls.append(("send", message))


class TestEmailHandler:
    @pytest.fixture(autouse=True)
    def fake_smtp(self, monkeypatch):
        """autouse: no test in this class can reach a real mail server."""
        monkeypatch.setattr(FakeSMTP, "calls", [])
        monkeypatch.setattr(email_handler.smtplib, "SMTP", FakeSMTP)
        monkeypatch.setattr(email_handler, "EMAIL_USER", "sender@example.com")
        monkeypatch.setattr(email_handler, "EMAIL_PASSWORD", "app-password")
        return FakeSMTP

    async def test_sends_message_and_returns_result(self, fake_smtp):
        result = await handle_send_email({**PAYLOAD, "html_body": "<p>Hello</p>"})

        # TLS must be on before the password is sent.
        assert [call[0] for call in fake_smtp.calls] == ["connect", "starttls", "login", "send"]
        message = fake_smtp.calls[-1][1]
        assert message["To"] == "someone@example.com"
        assert message["Subject"] == "Hi"
        assert [part.get_content_type() for part in message.get_payload()] == ["text/plain", "text/html"]

        assert result["sent"] is True
        assert result["to"] == "someone@example.com"
        assert result["message_id"] in message["Message-ID"]
        assert "sent_at" in result

    async def test_rejected_login_raises_clear_error(self, fake_smtp, monkeypatch):
        monkeypatch.setattr(fake_smtp, "refuse_login", True)
        with pytest.raises(ValueError, match="App Password"):
            await handle_send_email(PAYLOAD)
        assert "send" not in [call[0] for call in fake_smtp.calls]

    async def test_missing_credentials_fail_before_connecting(self, fake_smtp, monkeypatch):
        monkeypatch.setattr(email_handler, "EMAIL_PASSWORD", None)
        with pytest.raises(ValueError, match="EMAIL_PASSWORD"):
            await handle_send_email(PAYLOAD)
        assert fake_smtp.calls == []
