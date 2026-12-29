import { useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, Info, Languages, XCircle } from 'lucide-react';
import { getSkinMoodLabel, resolveAssetUrl } from './theme';
import type { SkinDefinition, SkinMood } from '@/shared/types';

export interface AvatarMoodBadgeProps {
  skin: SkinDefinition;
  mood?: SkinMood;
  size?: number;
  round?: boolean;
  preferHero?: boolean;
  showMoodDot?: boolean;
  alt?: string;
  className?: string;
}

export function AvatarMoodBadge({
  skin,
  mood = 'idle',
  size = 52,
  round = false,
  preferHero = false,
  showMoodDot = true,
  alt,
  className,
}: AvatarMoodBadgeProps) {
  const rawPath = preferHero
    ? skin.assets.hero ?? skin.assets.avatar ?? skin.assets.moods[mood]
    : skin.assets.moods[mood] ?? skin.assets.avatar ?? skin.assets.hero;

  const assetUrl = resolveAssetUrl(rawPath);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    setFailedUrl(null);
  }, [assetUrl]);

  const showImage = Boolean(assetUrl) && failedUrl !== assetUrl;

  return (
    <div
      className={`ac-avatar-badge${round ? ' is-round' : ''}${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      title={`${skin.shortName} · ${getSkinMoodLabel(mood)}`}
    >
      <div className="ac-avatar-badge-media">
        {showImage ? (
          <img
            src={assetUrl!}
            alt={alt ?? `${skin.name} ${getSkinMoodLabel(mood)}`}
            onError={() => setFailedUrl(assetUrl)}
          />
        ) : (
          <Languages size={Math.max(16, Math.round(size * 0.44))} strokeWidth={2} />
        )}
      </div>
      {showMoodDot ? (
        <span
          className="ac-avatar-mood-dot"
          data-mood={mood}
          aria-label={getSkinMoodLabel(mood)}
        />
      ) : null}
    </div>
  );
}

export interface SkinPillProps {
  skin: SkinDefinition;
  suffix?: string;
  onClick?: () => void;
  title?: string;
}

export function SkinPill({ skin, suffix, onClick, title }: SkinPillProps) {
  const label = suffix ? `${skin.shortName} · ${suffix}` : skin.shortName;
  const content = (
    <>
      <span
        className="ac-skin-pill-dot"
        style={{ background: skin.palette.gradient }}
        aria-hidden="true"
      />
      <span>{label}</span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className="ac-skin-pill"
        onClick={onClick}
        title={title ?? `切换皮肤：${skin.name}`}
      >
        {content}
      </button>
    );
  }

  return (
    <span className="ac-skin-pill" title={title ?? skin.name}>
      {content}
    </span>
  );
}

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
  id?: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  id,
}: ToggleSwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      className="ac-switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="ac-switch-thumb" aria-hidden="true" />
    </button>
  );
}

export interface SectionCardProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function SectionCard({
  title,
  description,
  icon,
  action,
  children,
  className,
}: SectionCardProps) {
  return (
    <section className={`ac-card${className ? ` ${className}` : ''}`}>
      <header className="ac-card-header">
        <div className="ac-card-title-group">
          {icon ? (
            <span className="ac-card-icon" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          <div>
            <h2 className="ac-card-title">{title}</h2>
            {description ? <p className="ac-card-desc">{description}</p> : null}
          </div>
        </div>
        {action ? <div>{action}</div> : null}
      </header>
      <div className="ac-card-body">{children}</div>
    </section>
  );
}

export function SkinSwatchBar({ skin }: { skin: SkinDefinition }) {
  const swatches = [
    skin.palette.primary,
    skin.palette.accent,
    skin.palette.bg,
    skin.palette.surfaceAlt,
    skin.palette.border,
  ];
  return (
    <div className="ac-swatch-bar" aria-label={`${skin.shortName} 色板`}>
      {swatches.map((color, idx) => (
        <span
          key={`${skin.id}-${idx}`}
          className="ac-swatch"
          style={{ background: color }}
          title={color}
        />
      ))}
    </div>
  );
}

export interface ToastState {
  message: string;
  tone: 'info' | 'success' | 'error';
}

export function ToastMessage({ toast }: { toast: ToastState | null }) {
  if (!toast) return null;
  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'error'
        ? XCircle
        : Info;
  return (
    <div className="ac-toast" data-tone={toast.tone} role="status" aria-live="polite">
      <Icon size={15} />
      <span>{toast.message}</span>
    </div>
  );
}
