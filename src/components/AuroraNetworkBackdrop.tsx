import React, { useEffect, useRef } from 'react';

interface AuroraNetworkBackdropProps {
  exchangeRate?: number;
  bcvRate?: number;
  paraleloRate?: number;
  dimmed?: boolean;
}

interface NetworkNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  hue: 'cyan' | 'violet';
}

function createNetworkNodes(width: number, height: number): NetworkNode[] {
  const count = width < 640 ? 18 : width < 1024 ? 26 : 34;
  return Array.from({ length: count }, (_, idx) => {
    const angle = ((idx * 137.5) % 360) * (Math.PI / 180);
    const speed = 0.08 + (idx % 4) * 0.035;
    return {
      x: (((idx * 53 + 17) % 97) / 100) * width,
      y: (((idx * 71 + 29) % 93) / 100) * height,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 1.2 + (idx % 3) * 0.45,
      alpha: 0.28 + (idx % 4) * 0.1,
      hue: idx % 2 === 0 ? 'cyan' : 'violet',
    };
  });
}

export const AuroraNetworkBackdrop: React.FC<AuroraNetworkBackdropProps> = ({
  dimmed = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = 1;
    let nodes = createNetworkNodes(width, height);
    let rafId = 0;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nodes = createNetworkNodes(width, height);
    };

    resize();
    window.addEventListener('resize', resize);

    const drawFrame = (animate: boolean) => {
      if (width === 0 || height === 0) return;
      ctx.clearRect(0, 0, width, height);

      const linkDistance = width < 640 ? 125 : 165;

      // Update positions gently
      if (animate) {
        for (const node of nodes) {
          node.x += node.vx;
          node.y += node.vy;

          if (node.x < 0) {
            node.x = 0;
            node.vx = Math.abs(node.vx);
          } else if (node.x > width) {
            node.x = width;
            node.vx = -Math.abs(node.vx);
          }

          if (node.y < 0) {
            node.y = 0;
            node.vy = Math.abs(node.vy);
          } else if (node.y > height) {
            node.y = height;
            node.vy = -Math.abs(node.vy);
          }
        }
      }

      // Draw fine connected commerce network lines
      ctx.lineWidth = 0.75;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < linkDistance) {
            const strength = 1 - dist / linkDistance;
            const lineAlpha = strength * 0.14;
            const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
            grad.addColorStop(
              0,
              a.hue === 'cyan'
                ? `rgba(34, 211, 238, ${lineAlpha})`
                : `rgba(139, 92, 246, ${lineAlpha})`
            );
            grad.addColorStop(
              1,
              b.hue === 'cyan'
                ? `rgba(34, 211, 238, ${lineAlpha})`
                : `rgba(139, 92, 246, ${lineAlpha})`
            );
            ctx.strokeStyle = grad;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Draw soft glowing network nodes
      for (const node of nodes) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle =
          node.hue === 'cyan'
            ? `rgba(34, 211, 238, ${node.alpha})`
            : `rgba(139, 92, 246, ${node.alpha})`;
        ctx.fill();
      }
    };

    const tick = () => {
      if (!document.hidden && !prefersReducedMotion) {
        drawFrame(true);
      }
      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    drawFrame(false);
    if (!prefersReducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
    >
      {/* Night-blue base (#0B0F1E) */}
      <div className="absolute inset-0 bg-[#0B0F1E]" />

      {/* Soft, diffuse Cyan & Violet Aurora corner glows */}
      <div
        className="absolute -top-40 -left-32 w-[640px] h-[540px] rounded-full blur-[160px] opacity-35"
        style={{
          background:
            'radial-gradient(circle, rgba(34,211,238,0.28) 0%, rgba(34,211,238,0.06) 48%, transparent 74%)',
        }}
      />
      <div
        className="absolute -top-28 -right-36 w-[660px] h-[560px] rounded-full blur-[170px] opacity-35"
        style={{
          background:
            'radial-gradient(circle, rgba(139,92,246,0.32) 0%, rgba(139,92,246,0.07) 48%, transparent 74%)',
        }}
      />
      <div
        className="absolute -bottom-44 -right-24 w-[620px] h-[500px] rounded-full blur-[165px] opacity-25"
        style={{
          background:
            'radial-gradient(circle, rgba(34,211,238,0.24) 0%, rgba(139,92,246,0.10) 52%, transparent 76%)',
        }}
      />
      <div
        className="absolute -bottom-44 -left-24 w-[600px] h-[480px] rounded-full blur-[165px] opacity-25"
        style={{
          background:
            'radial-gradient(circle, rgba(139,92,246,0.24) 0%, rgba(34,211,238,0.08) 50%, transparent 76%)',
        }}
      />

      {/* Subtle connected commerce particle & line network */}
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 w-full h-full transition-opacity duration-300 ${
          dimmed ? 'opacity-45' : 'opacity-85'
        }`}
      />

      {/* Gentle readability scrim */}
      <div
        className={`absolute inset-0 transition-opacity duration-300 ${
          dimmed
            ? 'bg-[radial-gradient(ellipse_at_center,rgba(11,15,30,0.42)_0%,rgba(11,15,30,0.78)_100%)]'
            : 'bg-[radial-gradient(ellipse_at_center,rgba(11,15,30,0.14)_0%,rgba(11,15,30,0.58)_100%)]'
        }`}
      />
    </div>
  );
};
