import { useRef } from "preact/hooks";
import {
  ATMOSPHERE_IDS, atmospherePalette, resolveAtmospherePreset,
  type AtmosphereId, type AtmospherePreset,
} from "../living-city";
import "./atmosphere-selector.css";

export interface AtmosphereSelectorProps {
  value?: AtmospherePreset;
  onChange: (id: AtmosphereId) => void;
  showSliders?: boolean;
  clouds?: number;
  haze?: number;
  onCloudsChange?: (value: number) => void;
  onHazeChange?: (value: number) => void;
}

const hex = (color: number) => "#" + color.toString(16).padStart(6, "0");

export function AtmosphereSelector({
  value, onChange, showSliders = false, clouds, haze, onCloudsChange, onHazeChange,
}: AtmosphereSelectorProps) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = resolveAtmospherePreset(value);
  const palette = atmospherePalette(selected);
  const controls = [
    ["Clouds", clouds ?? palette.cloudCoverage, onCloudsChange],
    ["Haze", haze ?? palette.fogDensity / 0.0006, onHazeChange],
  ] as const;

  return <div class="atmosphere-selector">
    <div class="atmosphere-selector__row" role="radiogroup" aria-label="Atmosphere">
      {ATMOSPHERE_IDS.map((id, i) => {
        const p = atmospherePalette(id);
        const active = selected === id;
        return <button type="button" class="atmosphere-selector__swatch" key={id}
          ref={el => { buttons.current[i] = el; }}
          role="radio" aria-checked={active} aria-label={p.label} tabIndex={active ? 0 : -1}
          data-sky={id}
          style={{ "--zenith": hex(p.zenith), "--horizon": hex(p.horizon) }}
          onClick={() => onChange(id)}
          onKeyDown={event => {
            const count = ATMOSPHERE_IDS.length;
            let next: number;
            switch (event.key) {
              case "ArrowLeft": case "ArrowUp": next = (i + count - 1) % count; break;
              case "ArrowRight": case "ArrowDown": next = (i + 1) % count; break;
              case "Home": next = 0; break;
              case "End": next = count - 1; break;
              default: return;
            }
            event.preventDefault();
            event.stopPropagation();
            buttons.current[next]?.focus();
            onChange(ATMOSPHERE_IDS[next]!);
          }}>
          <span class="atmosphere-selector__sun" aria-hidden="true" style={{
            left: `${50 + 26 * Math.sin(p.azimuth * Math.PI / 180)}%`,
            bottom: `calc(2px + (100% - 6px) * ${p.elevation / 90})`,
            backgroundImage: `linear-gradient(${hex(p.discTop)}, ${hex(p.discBottom)})`,
          }}/>
          <span aria-hidden="true" class="atmosphere-selector__label">{p.label}</span>
        </button>;
      })}
    </div>
    {showSliders && controls.map(([label, amount, change]) =>
      <label class="atmosphere-selector__control" key={label}>
        <span>{label}</span>
        <input type="range" min={0} max={1} step={0.01} value={amount}
          disabled={!change} onInput={e => change?.(e.currentTarget.valueAsNumber)}/>
        <output>{Math.round(amount * 100)}%</output>
      </label>)}
  </div>;
}
