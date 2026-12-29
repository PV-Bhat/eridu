export interface StopItem<T> {
  readonly value: T;
  readonly label: string;
}

export function StopSlider<T>({
  label,
  stops,
  index,
  onChange,
  valueText,
}: {
  label: string;
  stops: readonly StopItem<T>[];
  index: number;
  onChange: (nextIndex: number) => void;
  valueText?: string;
}) {
  return (
    <div class="g-slider-wrap">
      <input
        type="range"
        class="g-slider-input"
        min={0}
        max={stops.length - 1}
        step={1}
        value={index}
        aria-label={label}
        aria-valuetext={valueText ?? stops[index]?.label}
        onInput={(e) => onChange(Number((e.currentTarget as HTMLInputElement).value))}
      />
      <div class="g-slider-stops">
        {stops.map((s, i) => (
          <button
            key={s.label}
            type="button"
            class="g-slider-stop"
            data-active={i === index ? "true" : undefined}
            onClick={() => onChange(i)}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
