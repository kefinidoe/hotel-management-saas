import { PRODUCT_NAME } from "@/lib/brand";
import clsx from "clsx";

type ImarishaLodgeBrandProps = {
  className?: string;
  iconOnly?: boolean;
  iconClassName?: string;
  light?: boolean;
  hotelName?: string | null;
  hotelLogo?: string | null;
};

export default function ImarishaLodgeBrand({
  className,
  iconOnly = false,
  iconClassName,
  light = false,
  hotelName,
  hotelLogo,
}: ImarishaLodgeBrandProps) {
  const displayName = hotelName || PRODUCT_NAME;
  return (
    <span className={clsx("inline-flex items-center gap-2.5", className)}>
      <span
        className={clsx(
          "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl overflow-hidden bg-[#FEF7EA] shadow-sm border border-[#D8C7A6]/80",
          iconClassName
        )}
        aria-hidden="true"
      >
        {hotelLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={hotelLogo}
            alt={displayName}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src="/images/imarisha-mark.png"
            alt={displayName}
            width={128}
            height={128}
            className="w-full h-full object-contain"
          />
        )}
      </span>
      {!iconOnly && (
        <span
          className={clsx(
            "text-lg font-bold tracking-tight truncate max-w-[200px]",
            light ? "text-sidebar-text" : "text-navy"
          )}
          title={displayName}
        >
          {displayName}
        </span>
      )}
    </span>
  );
}
