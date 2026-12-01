interface BrandMarkProps {
  appName: string;
  logoUrl: string | null;
  size?: "sm" | "lg";
}

export function BrandMark({ appName, logoUrl, size = "sm" }: BrandMarkProps) {
  const iconBox = size === "lg" ? "h-10 w-10 rounded-xl" : "h-7 w-7 rounded-lg";
  const textSize = size === "lg" ? "text-xl" : "text-base";

  return (
    <div className="flex items-center gap-2.5">
      {logoUrl && (
        <img
          src={logoUrl}
          alt={appName}
          className={`${iconBox} object-contain`}
        />
      )}
      <span className={`${textSize} font-semibold tracking-tight`}>{appName}</span>
    </div>
  );
}
