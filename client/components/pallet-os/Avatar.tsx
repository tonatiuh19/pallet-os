import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Initials stay under the photo until it has decoded, then the photo fades in. */
export default function Avatar({ src, initials, className }: { src?: string | null; initials: string; className?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(false), [src]);
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold", className)}>
      {src && ready ? null : <span>{initials}</span>}
      {src ? (
        <img
          src={src}
          alt=""
          ref={(node) => { if (node?.complete && node.naturalWidth) setReady(true); }}
          onLoad={() => setReady(true)}
          className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-500", ready ? "opacity-100" : "opacity-0")}
        />
      ) : null}
    </span>
  );
}
