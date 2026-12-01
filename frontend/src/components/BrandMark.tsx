import { Mail } from "lucide-react";

interface BrandMarkProps {
  appName: string;
  logoUrl: string | null;
  size?: "sm" | "lg";
}

export function BrandMark({ appName, logoUrl, size = "sm" }: BrandMarkProps) {
  const iconBox = size === "lg" ? "h-10 w-10 rounded-xl" : "h-7 w-7 rounded-lg";
  const iconSize = size === "lg" ? "h-5 w-5" : "h-4 w-4";
  const textSize = size === "lg" ? "text-xl" : "text-base";

  return (
    <div className="flex items-center gap-2.5">
      {logoUrl ? (
        <img
          src={logoUrl}
          alt={appName}
          className={`${iconBox} object-contain`}
        />
      ) : (
        <div
          className={`${iconBox} flex items-center justify-center bg-primary text-primary-foreground`}
        >
          <Mail className={iconSize} />
        </div>
      )}
      <span className={`${textSize} font-semibold tracking-tight`}>{appName}</span>
    </div>
  );
}
