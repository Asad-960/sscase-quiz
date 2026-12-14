import Image from "next/image";

export function CaseLogo({ compact = false }: { compact?: boolean }) {
  return (
    <Image
      src="/case-logo.png"
      alt="Sir Syed CASE Institute of Technology"
      width={446}
      height={133}
      unoptimized
      className={compact ? "h-auto w-28 shrink-0 sm:w-36" : "h-auto w-36 shrink-0 sm:w-44"}
    />
  );
}
