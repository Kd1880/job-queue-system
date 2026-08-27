interface CheckboxGroupProps<T extends string> {
  label: string;
  options: readonly T[];
  selected: T[];
  onChange: (next: T[]) => void;
}

export function CheckboxGroup<T extends string>({ label, options, selected, onChange }: CheckboxGroupProps<T>) {
  const toggle = (option: T) => {
    onChange(selected.includes(option) ? selected.filter((o) => o !== option) : [...selected, option]);
  };

  return (
    <div>
      <span className="mb-1.5 block text-xs font-medium text-subtle">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const active = selected.includes(option);
          return (
            <button
              key={option}
              type="button"
              onClick={() => toggle(option)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                active
                  ? "border-accent/60 bg-accent/15 text-accent"
                  : "border-border-strong bg-surface-raised text-subtle hover:border-accent/40"
              }`}
            >
              {option}
            </button>
          );
        })}
      </div>
    </div>
  );
}
