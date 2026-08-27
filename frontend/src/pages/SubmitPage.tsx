import { SubmitJobForm } from "../components/submit/SubmitJobForm";
import { Card } from "../components/ui/Card";

export function SubmitPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <Card title="Submit a new job">
        <SubmitJobForm />
      </Card>
    </div>
  );
}
