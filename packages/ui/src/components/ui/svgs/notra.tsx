interface NotraProps {
  className?: string;
}

/** Kolaria mark — cyan sphere avatar with neutral dark eyes. */
export function Kolaria({ className }: NotraProps) {
  return (
    <img alt="Kolaria" className={className} src="/favicon.svg" />
  );
}
