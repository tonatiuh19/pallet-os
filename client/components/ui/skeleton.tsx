import { cn } from "@/lib/utils";

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("pallet-bone rounded-2xl", className)}
      aria-hidden
      {...props}
    />
  );
}

export { Skeleton };
