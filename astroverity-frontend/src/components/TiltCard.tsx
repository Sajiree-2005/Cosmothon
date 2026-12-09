import { motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import type { ReactNode, PointerEvent } from 'react';

/** Card that leans toward the pointer in 3D. Disabled for touch and reduced-motion (CSS handles the latter). */
export default function TiltCard({ children, className = '', max = 9 }: { children: ReactNode; className?: string; max?: number }) {
  const x = useMotionValue(0), y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 160, damping: 18 }), sy = useSpring(y, { stiffness: 160, damping: 18 });
  const rx = useTransform(sy, [-0.5, 0.5], [max, -max]), ry = useTransform(sx, [-0.5, 0.5], [-max, max]);
  const gx = useTransform(sx, [-0.5, 0.5], ['20%', '80%']), gy = useTransform(sy, [-0.5, 0.5], ['20%', '80%']);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    const r = e.currentTarget.getBoundingClientRect();
    x.set((e.clientX - r.left) / r.width - 0.5); y.set((e.clientY - r.top) / r.height - 0.5);
  };
  return (
    <motion.div onPointerMove={move} onPointerLeave={() => { x.set(0); y.set(0); }} style={{ rotateX: rx, rotateY: ry, transformPerspective: 900, transformStyle: 'preserve-3d' }} className={`glass relative overflow-hidden ${className}`} whileHover={{ scale: 1.015 }}>
      <motion.div aria-hidden className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 hover:opacity-100" style={{ background: useTransform([gx, gy], ([a, b]) => `radial-gradient(260px circle at ${a} ${b}, rgba(255,255,255,.12), transparent 60%)`) }} />
      <div style={{ transform: 'translateZ(30px)' }}>{children}</div>
    </motion.div>
  );
}
