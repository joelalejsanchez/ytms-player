import React from "react";

interface AppLogoProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
  useOriginalColor?: boolean;
}

export const AppLogo = React.memo(
  ({ className = "h-5 w-5", useOriginalColor = false, ...props }: AppLogoProps) => {
    return (
      <svg
        viewBox="0 0 512 512"
        fill="none"
        className={className}
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        {...props}
      >
        {useOriginalColor && (
          <defs>
            <linearGradient
              id="ytro-pulse-horizon"
              x1="112"
              y1="120"
              x2="400"
              y2="392"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#48639C" />
              <stop offset="50%" stopColor="#6868C2" />
              <stop offset="100%" stopColor="#976391" />
            </linearGradient>
          </defs>
        )}
        <rect
          x="76"
          y="148"
          width="46"
          height="164"
          rx="23"
          fill={useOriginalColor ? "url(#ytro-pulse-horizon)" : "currentColor"}
          opacity="0.6"
        />
        <rect
          x="154"
          y="102"
          width="46"
          height="236"
          rx="23"
          fill={useOriginalColor ? "url(#ytro-pulse-horizon)" : "currentColor"}
          opacity="0.85"
        />
        <rect
          x="233"
          y="174"
          width="46"
          height="262"
          rx="23"
          fill={useOriginalColor ? "#EEF0F2" : "currentColor"}
        />
        <rect
          x="312"
          y="102"
          width="46"
          height="236"
          rx="23"
          fill={useOriginalColor ? "url(#ytro-pulse-horizon)" : "currentColor"}
          opacity="0.85"
        />
        <rect
          x="390"
          y="148"
          width="46"
          height="164"
          rx="23"
          fill={useOriginalColor ? "url(#ytro-pulse-horizon)" : "currentColor"}
          opacity="0.6"
        />
      </svg>
    );
  },
);

AppLogo.displayName = "AppLogo";
