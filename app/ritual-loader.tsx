export function RitualLoader({
  variant,
}: {
  variant: "card" | "gallery";
}) {
  return (
    <span className={`ritual-loader is-${variant}`} aria-hidden="true">
      <i className="ritual-loader-ring ring-outer" />
      <i className="ritual-loader-ring ring-inner" />
      <span className="ritual-loader-axis axis-horizontal" />
      <span className="ritual-loader-axis axis-vertical" />
      <span className="ritual-loader-core" />
      <span className="ritual-loader-stars">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="ritual-loader-progress">
        <i />
      </span>
    </span>
  );
}
