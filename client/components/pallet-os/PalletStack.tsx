import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

const COS = Math.cos(Math.PI / 6);
const SCALE = 50;
const SLAB = 20;
const PAD = 10;

type Point = [number, number];

function project(x: number, y: number, z: number): Point {
  return [(x - y) * COS * SCALE, (x + y) * 0.5 * SCALE - z];
}

function toPoints(points: Point[]) {
  return points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
}

interface SlabProps {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  z0: number;
  z1: number;
  partial?: boolean;
  delay: number;
}

function Slab({ x0, y0, x1, y1, z0, z1, partial, delay }: SlabProps) {
  const top = [
    project(x0, y0, z1),
    project(x1, y0, z1),
    project(x1, y1, z1),
    project(x0, y1, z1),
  ];
  const left = [
    project(x0, y1, z0),
    project(x1, y1, z0),
    project(x1, y1, z1),
    project(x0, y1, z1),
  ];
  const right = [
    project(x1, y0, z0),
    project(x1, y1, z0),
    project(x1, y1, z1),
    project(x1, y0, z1),
  ];

  const tone = partial
    ? { top: "fill-amber", left: "fill-amber-deep", right: "fill-amber/80" }
    : { top: "fill-jasmine", left: "fill-tea-700", right: "fill-tea-500" };

  return (
    <motion.g
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay, ease: "easeOut" }}
    >
      <polygon points={toPoints(left)} className={cn(tone.left, "stroke-tea-900/40")} strokeWidth={1} />
      <polygon points={toPoints(right)} className={cn(tone.right, "stroke-tea-900/40")} strokeWidth={1} />
      <polygon points={toPoints(top)} className={cn(tone.top, "stroke-tea-900/40")} strokeWidth={1} />
    </motion.g>
  );
}

interface PalletStackProps {
  pallets: number;
  loose?: number;
  casesPerPallet: number;
  maxSlabs?: number;
  label: string;
  className?: string;
}

export function PalletStack({
  pallets,
  loose = 0,
  casesPerPallet,
  maxSlabs = 8,
  label,
  className,
}: PalletStackProps) {
  const slabs = Math.min(pallets, maxSlabs);
  const looseHeight = loose > 0 ? Math.max(6, (loose / casesPerPallet) * SLAB) : 0;
  const totalHeight = slabs * SLAB + looseHeight;
  const minX = -COS * SCALE - PAD;
  const minY = -totalHeight - PAD;
  const width = 2 * COS * SCALE + PAD * 2;
  const height = totalHeight + SCALE + PAD * 2;
  const [gx, gy] = project(0.5, 0.5, 0);

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${minX} ${minY} ${width} ${height}`}
      className={cn("h-auto w-full max-w-[220px] overflow-visible", className)}
    >
      <ellipse cx={gx} cy={gy} rx={SCALE * 0.95} ry={SCALE * 0.46} className="fill-tea-900/15" />
      {slabs === 0 && looseHeight === 0 && (
        <polygon
          points={toPoints([
            project(0, 0, 0),
            project(1, 0, 0),
            project(1, 1, 0),
            project(0, 1, 0),
          ])}
          className="fill-none stroke-tea-900/30"
          strokeDasharray="3 3"
        />
      )}
      {Array.from({ length: slabs }, (_, i) => (
        <Slab
          key={`pallet-${i}`}
          x0={0}
          y0={0}
          x1={1}
          y1={1}
          z0={i * SLAB}
          z1={(i + 1) * SLAB}
          delay={i * 0.04}
        />
      ))}
      {looseHeight > 0 && (
        <Slab
          x0={0.16}
          y0={0.16}
          x1={0.84}
          y1={0.84}
          z0={slabs * SLAB}
          z1={slabs * SLAB + looseHeight}
          partial
          delay={slabs * 0.04}
        />
      )}
    </svg>
  );
}
