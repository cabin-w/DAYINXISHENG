interface BrandMarkProps {
  size?: number;
}

/**
 * A hairline square frame holding the character 声 — paper ground, ink serif
 * glyph, no filled block. It replaces the previous round waveform bead and
 * reads as a quiet editorial mark rather than an audio-app badge.
 */
export function BrandMark({ size = 28 }: BrandMarkProps) {
  return (
    <span
      className="brand-seal"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.58) }}
      aria-hidden="true"
    >
      声
    </span>
  );
}

interface BrandProps {
  onClick?: () => void;
  compact?: boolean;
}

export function Brand({ onClick, compact = false }: BrandProps) {
  const content = <BrandMark size={compact ? 26 : 28} />;

  if (!onClick) {
    return <div className="brand brand--static">{content}</div>;
  }

  return (
    <button type="button" className="brand" onClick={onClick} aria-label="回到首页">
      {content}
    </button>
  );
}
