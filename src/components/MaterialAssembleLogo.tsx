import React, { useId, useState } from 'react';

interface MaterialAssembleLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showText?: boolean;
  className?: string;
  variant?: 'full' | 'compact' | 'monochrome';
  heroShowcase?: boolean;
}

export const MaterialAssembleLogo: React.FC<MaterialAssembleLogoProps> = ({
  size = 'md',
  showText = true,
  className = '',
  variant = 'full',
  heroShowcase = false,
}) => {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');

  const [tilt, setTilt] = useState<{ rx: number; ry: number; active: boolean }>({
    rx: 0,
    ry: 0,
    active: false,
  });
  const [pulseKey, setPulseKey] = useState(0);

  const iconDimensions = heroShowcase
    ? 'w-32 h-32 sm:w-40 sm:h-40 lg:w-44 lg:h-44'
    : {
        xs: 'w-6 h-6',
        sm: 'w-8 h-8 sm:w-9 sm:h-9',
        md: 'w-10 h-10',
        lg: 'w-12 h-12',
        xl: 'w-20 h-20 sm:w-24 sm:h-24',
      }[size];

  const frameRadius = heroShowcase
    ? 'rounded-[32px]'
    : {
        xs: 'rounded-lg',
        sm: 'rounded-xl',
        md: 'rounded-xl',
        lg: 'rounded-2xl',
        xl: 'rounded-3xl',
      }[size];

  const innerFrameRadius = heroShowcase
    ? 'rounded-[30px]'
    : {
        xs: 'rounded-[6.5px]',
        sm: 'rounded-[10.5px]',
        md: 'rounded-[10.5px]',
        lg: 'rounded-[14.5px]',
        xl: 'rounded-[22.5px]',
      }[size];

  const textSizeClasses = {
    xs: { title: 'text-xs', subtitle: 'text-[9px]' },
    sm: { title: 'text-sm sm:text-[15px]', subtitle: 'text-[10px]' },
    md: { title: 'text-base sm:text-lg', subtitle: 'text-[10px] sm:text-xs' },
    lg: { title: 'text-lg sm:text-xl', subtitle: 'text-xs' },
    xl: { title: 'text-2xl sm:text-3xl', subtitle: 'text-sm' },
  }[size];

  const isMono = variant === 'monochrome';

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!heroShowcase) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-ny * 16).toFixed(2)),
      ry: Number((nx * 16).toFixed(2)),
      active: true,
    });
  };

  const handlePointerLeave = () => {
    if (!heroShowcase) return;
    setTilt({ rx: 0, ry: 0, active: false });
  };

  const triggerPulse = () => {
    if (!heroShowcase) return;
    setPulseKey((k) => k + 1);
  };

  const cyanId = `aurora-cyan-${uid}`;
  const cyanBevelId = `aurora-cyan-bevel-${uid}`;
  const violetId = `aurora-violet-${uid}`;
  const violetBevelId = `aurora-violet-bevel-${uid}`;
  const coreBgId = `aurora-core-bg-${uid}`;
  const prismCoreId = `aurora-prism-core-${uid}`;
  const glowFilterId = `aurora-emblem-glow-${uid}`;

  return (
    <div
      className={`inline-flex items-center gap-2.5 sm:gap-3 select-none min-w-0 max-w-full group ${
        heroShowcase ? 'justify-center' : ''
      } ${className}`}
    >
      {/* Kinetic Aurora Crest Container */}
      <div
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onClick={triggerPulse}
        className={`relative ${iconDimensions} shrink-0 flex items-center justify-center ${
          heroShowcase ? 'cursor-pointer aurora-logo-float' : ''
        }`}
        style={
          heroShowcase
            ? {
                transform: `perspective(760px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) scale(${
                  tilt.active ? 1.045 : 1
                })`,
                transition: tilt.active
                  ? 'transform 90ms cubic-bezier(0.16, 1, 0.3, 1)'
                  : 'transform 380ms cubic-bezier(0.16, 1, 0.3, 1)',
              }
            : undefined
        }
      >
        {/* Hero Orbital Precision Vector Rings (no decorative dots) */}
        {heroShowcase && (
          <>
            <svg
              viewBox="0 0 180 180"
              aria-hidden="true"
              className="pointer-events-none absolute -inset-5 sm:-inset-6 w-[calc(100%+2.5rem)] sm:w-[calc(100%+3rem)] h-[calc(100%+2.5rem)] sm:h-[calc(100%+3rem)] aurora-logo-spin opacity-65 group-hover:opacity-100 transition-opacity duration-300"
              fill="none"
            >
              <circle
                cx="90"
                cy="90"
                r="84"
                stroke="#22D3EE"
                strokeOpacity="0.32"
                strokeWidth="1.2"
                strokeDasharray="42 24 14 28"
                strokeLinecap="round"
              />
            </svg>
            <svg
              viewBox="0 0 180 180"
              aria-hidden="true"
              className="pointer-events-none absolute -inset-2.5 sm:-inset-3 w-[calc(100%+1.25rem)] sm:w-[calc(100%+1.5rem)] h-[calc(100%+1.25rem)] sm:h-[calc(100%+1.5rem)] aurora-logo-spin-reverse opacity-55 group-hover:opacity-95 transition-opacity duration-300"
              fill="none"
            >
              <circle
                cx="90"
                cy="90"
                r="86"
                stroke="#8B5CF6"
                strokeOpacity="0.38"
                strokeWidth="1.2"
                strokeDasharray="28 36 10 24"
                strokeLinecap="round"
              />
            </svg>
          </>
        )}

        {/* Interactive Click Pulse Wave */}
        {heroShowcase && pulseKey > 0 && (
          <span
            key={pulseKey}
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${frameRadius} border-2 border-[#22D3EE]/70 aurora-pulse-wave`}
          />
        )}

        {/* Main Chamfered Crest with Rotating Conic Aurora Border */}
        <div
          className={`relative w-full h-full ${frameRadius} p-[1.5px] overflow-hidden shadow-[0_0_24px_-6px_rgba(34,211,238,0.45),0_0_20px_-8px_rgba(139,92,246,0.45)] group-hover:shadow-[0_0_32px_-4px_rgba(34,211,238,0.68),0_0_28px_-6px_rgba(139,92,246,0.62)] transition-all duration-200 ${
            !heroShowcase ? 'group-hover:scale-[1.06]' : ''
          }`}
        >
          {/* Rotating Aurora Conic Rim */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[65%] aurora-logo-spin"
            style={{
              background: isMono
                ? 'conic-gradient(from 0deg, rgba(241,245,249,0.55), rgba(148,163,184,0.18), rgba(241,245,249,0.6), rgba(148,163,184,0.15), rgba(241,245,249,0.55))'
                : 'conic-gradient(from 0deg, #22D3EE 0deg, #38BDF8 75deg, #8B5CF6 165deg, #34D399 255deg, #22D3EE 360deg)',
            }}
          />

          {/* Inner Precision Obsidian Vault */}
          <div
            className={`relative w-full h-full ${innerFrameRadius} bg-[#070B18] overflow-hidden flex items-center justify-center`}
          >
            <svg
              viewBox="0 0 128 128"
              role="img"
              aria-label="Smith Solutions E-Commerce Logo"
              className="relative w-full h-full"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <radialGradient id={coreBgId} cx="35%" cy="25%" r="85%">
                  <stop offset="0%" stopColor={isMono ? '#1E293B' : '#142044'} />
                  <stop offset="55%" stopColor="#090E20" />
                  <stop offset="100%" stopColor="#050814" />
                </radialGradient>

                <linearGradient id={cyanId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={isMono ? '#F8FAFC' : '#A5F3FC'} />
                  <stop offset="48%" stopColor={isMono ? '#CBD5E1' : '#22D3EE'} />
                  <stop offset="100%" stopColor={isMono ? '#94A3B8' : '#0284C7'} />
                </linearGradient>

                <linearGradient id={cyanBevelId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={isMono ? '#E2E8F0' : '#0E7490'} />
                  <stop offset="100%" stopColor={isMono ? '#64748B' : '#155E75'} />
                </linearGradient>

                <linearGradient id={violetId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={isMono ? '#E2E8F0' : '#DDD6FE'} />
                  <stop offset="50%" stopColor={isMono ? '#94A3B8' : '#8B5CF6'} />
                  <stop offset="100%" stopColor={isMono ? '#475569' : '#6D28D9'} />
                </linearGradient>

                <linearGradient id={violetBevelId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={isMono ? '#64748B' : '#5B21B6'} />
                  <stop offset="100%" stopColor={isMono ? '#334155' : '#4C1D95'} />
                </linearGradient>

                <linearGradient id={prismCoreId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="50%" stopColor={isMono ? '#E2E8F0' : '#A5F3FC'} />
                  <stop offset="100%" stopColor={isMono ? '#CBD5E1' : '#34D399'} />
                </linearGradient>

                <filter id={glowFilterId} x="-18%" y="-18%" width="136%" height="136%">
                  <feDropShadow
                    dx="0"
                    dy="3"
                    stdDeviation="3"
                    floodColor={isMono ? '#000000' : '#0EA5E9'}
                    floodOpacity="0.35"
                  />
                </filter>
              </defs>

              {/* Obsidian Vault Backdrop */}
              <rect width="128" height="128" rx="28" fill={`url(#${coreBgId})`} />

              {/* Diagonal Architectural Prism Facet Accents */}
              <path
                d="M 0 88 L 88 0 L 128 0 L 128 24 L 24 128 L 0 128 Z"
                fill={isMono ? '#FFFFFF' : '#22D3EE'}
                fillOpacity="0.045"
              />
              <circle
                cx="64"
                cy="64"
                r="47"
                stroke={isMono ? '#CBD5E1' : '#22D3EE'}
                strokeOpacity="0.14"
                strokeWidth="1.2"
                strokeDasharray="18 10"
              />

              {/* 3D Kinetic Faceted "S" Nexus Monogram */}
              <g filter={`url(#${glowFilterId})`}>
                {/* 3D Depth Extrusion Shadows */}
                <path
                  d="M 96 32 L 48 32 L 31 49 L 31 65 L 45 75 L 65 75 L 55 61 L 47 61 L 45 59 L 45 51 L 52 45 L 90 45 Z"
                  fill={`url(#${cyanBevelId})`}
                  opacity="0.92"
                />
                <path
                  d="M 63 61 L 83 61 L 97 71 L 97 87 L 80 104 L 32 104 L 38 91 L 76 91 L 83 85 L 83 77 L 81 75 L 73 75 Z"
                  fill={`url(#${violetBevelId})`}
                  opacity="0.95"
                />

                {/* Upper Kinetic Wing (Aurora Cyan) */}
                <path
                  d="M 96 28 L 48 28 L 31 45 L 31 61 L 45 71 L 65 71 L 55 57 L 47 57 L 45 55 L 45 47 L 52 41 L 90 41 Z"
                  fill={`url(#${cyanId})`}
                  stroke={isMono ? '#F8FAFC' : '#CFFAFE'}
                  strokeOpacity="0.75"
                  strokeWidth="1.1"
                  strokeLinejoin="round"
                />
                {/* Crisp Top-Left Specular Bevel Highlight */}
                <path
                  d="M 48 28 L 96 28 L 93 33 L 50 33 L 35 47 L 31 45 Z"
                  fill="#FFFFFF"
                  fillOpacity="0.32"
                />

                {/* Lower Kinetic Wing (Electric Violet) */}
                <path
                  d="M 63 57 L 83 57 L 97 67 L 97 83 L 80 100 L 32 100 L 38 87 L 76 87 L 83 81 L 83 73 L 81 71 L 73 71 Z"
                  fill={`url(#${violetId})`}
                  stroke={isMono ? '#E2E8F0' : '#EDE9FE'}
                  strokeOpacity="0.7"
                  strokeWidth="1.1"
                  strokeLinejoin="round"
                />
                {/* Crisp Lower Inner Highlight */}
                <path
                  d="M 63 57 L 83 57 L 97 67 L 92 70 L 81 61 L 66 61 Z"
                  fill="#FFFFFF"
                  fillOpacity="0.22"
                />

                {/* Interlocking Velocity Lightning-Prism Bridge */}
                <path
                  d="M 56 54 L 63 54 L 72 74 L 65 74 Z"
                  fill={`url(#${prismCoreId})`}
                  stroke="#FFFFFF"
                  strokeOpacity="0.85"
                  strokeWidth="0.9"
                  strokeLinejoin="round"
                />
              </g>
            </svg>

            {/* Specular Light Sheen Sweep (GPU transform-only) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/30 to-transparent aurora-logo-sheen group-hover:opacity-100"
            />
          </div>
        </div>
      </div>

      {/* Dynamic Aurora Wordmark */}
      {showText && (
        <div className="flex flex-col min-w-0">
          <div className="flex items-baseline gap-1.5 leading-none min-w-0">
            <span
              className={`font-bold tracking-tight font-display whitespace-nowrap truncate ${textSizeClasses.title}`}
            >
              <span className="text-[#F8FAFC]">Smith</span>{' '}
              <span
                className={
                  isMono
                    ? 'text-[#CBD5E1]'
                    : 'bg-gradient-to-r from-[#22D3EE] via-[#60A5FA] to-[#A78BFA] bg-clip-text text-transparent group-hover:from-[#67E8F9] group-hover:via-[#22D3EE] group-hover:to-[#C4B5FD] transition-all duration-200'
                }
              >
                Solutions
              </span>
            </span>
            <span
              className={`${
                isMono ? 'text-[#94A3B8]' : 'text-[#22D3EE]'
              } font-mono font-semibold text-[10px] sm:text-[11px] tracking-wider uppercase whitespace-nowrap shrink-0 ${
                variant === 'compact' ? 'hidden sm:inline' : ''
              }`}
            >
              E-Commerce
            </span>
          </div>
          {variant !== 'compact' && (
            <span className={`text-[#94A3B8] font-mono tracking-wider mt-1 truncate ${textSizeClasses.subtitle}`}>
              Aurora Digital · Venezuela
            </span>
          )}
        </div>
      )}
    </div>
  );
};
