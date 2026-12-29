export function Cutout({
  model,
  alt,
  width = 160,
  className = "",
  eager = false,
}: {
  model: string;
  alt: string;
  width?: number;
  className?: string;
  eager?: boolean;
}) {
  return (
    <span class={`g-cutout ${className}`} style={{ width: `${width}px` }}>
      <img
        src={`./guide/models/${model}.webp`}
        alt={alt}
        width={width}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
      />
    </span>
  );
}
