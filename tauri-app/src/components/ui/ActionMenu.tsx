import { Loader2, MoreVertical } from "lucide-react";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export interface ActionMenuItem {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void | Promise<void>;
  variant?: "default" | "danger";
  disabled?: boolean;
}

export interface ActionMenuProps {
  items: ActionMenuItem[];
  triggerIcon?: React.ReactNode;
  triggerClassName?: string;
  menuClassName?: string;
  align?: "left" | "right";
  direction?: "down" | "up";
  ariaLabel?: string;
  title?: string;
  isLoading?: boolean;
}

export const ActionMenu: React.FC<ActionMenuProps> = React.memo(
  ({
    items,
    triggerIcon,
    triggerClassName,
    menuClassName,
    align = "right",
    direction = "down",
    ariaLabel = "Opciones",
    title = "Más opciones",
    isLoading = false,
  }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
    const containerRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    const updateMenuPosition = useCallback(() => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const gap = 4;
      const estimatedHeight = Math.max(items.length * 32 + 12, 80);
      const viewportHeight = window.innerHeight || 800;
      const viewportWidth = window.innerWidth || 1280;

      const shouldOpenUp =
        direction === "up" ||
        (direction === "down" &&
          viewportHeight - rect.bottom < estimatedHeight &&
          rect.top > estimatedHeight);

      const style: React.CSSProperties = {
        position: "fixed",
        zIndex: 9999,
      };

      if (shouldOpenUp) {
        style.bottom = Math.max(8, viewportHeight - rect.top + gap);
      } else {
        style.top = Math.min(viewportHeight - 8, rect.bottom + gap);
      }

      if (align === "right") {
        style.right = Math.max(8, viewportWidth - rect.right);
      } else {
        style.left = Math.max(8, rect.left);
      }

      setMenuStyle(style);
    }, [align, direction, items.length]);

    const toggleOpen = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        if (isLoading) return;
        setIsOpen((prev) => !prev);
      },
      [isLoading],
    );

    const closeMenu = useCallback(() => {
      setIsOpen(false);
      triggerRef.current?.focus();
    }, []);

    useLayoutEffect(() => {
      if (!isOpen) return;
      updateMenuPosition();
    }, [isOpen, updateMenuPosition]);

    // Manejo accesible de teclado: Escape, flechas arriba/abajo, scroll/resize y click fuera
    useEffect(() => {
      if (!isOpen) return;

      const handleClickOutside = (e: MouseEvent | TouchEvent) => {
        const target = e.target as Node;
        const insideTrigger = containerRef.current?.contains(target) ?? false;
        const insideMenu = menuRef.current?.contains(target) ?? false;
        if (!insideTrigger && !insideMenu) {
          setIsOpen(false);
        }
      };

      const handleReposition = () => {
        updateMenuPosition();
      };

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          closeMenu();
          return;
        }

        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          if (!menuRef.current) return;
          const buttons = Array.from(
            menuRef.current.querySelectorAll<HTMLButtonElement>(
              "button:not([disabled])",
            ),
          );
          if (buttons.length === 0) return;

          const currentIndex = buttons.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          if (e.key === "ArrowDown") {
            const next = currentIndex < buttons.length - 1 ? currentIndex + 1 : 0;
            buttons[next]?.focus();
          } else {
            const prev = currentIndex > 0 ? currentIndex - 1 : buttons.length - 1;
            buttons[prev]?.focus();
          }
        }
      };

      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("touchstart", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
      window.addEventListener("resize", handleReposition);
      window.addEventListener("scroll", handleReposition, true);

      // Enfocar automáticamente el primer elemento del menú
      const timer = setTimeout(() => {
        const firstBtn = menuRef.current?.querySelector<HTMLButtonElement>(
          "button:not([disabled])",
        );
        firstBtn?.focus();
      }, 30);

      return () => {
        clearTimeout(timer);
        document.removeEventListener("mousedown", handleClickOutside);
        document.removeEventListener("touchstart", handleClickOutside);
        document.removeEventListener("keydown", handleKeyDown);
        window.removeEventListener("resize", handleReposition);
        window.removeEventListener("scroll", handleReposition, true);
      };
    }, [isOpen, closeMenu, updateMenuPosition]);

    const menuNode = isOpen ? (
      <div
        ref={menuRef}
        role="menu"
        aria-orientation="vertical"
        style={menuStyle}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "min-w-[170px] rounded-lg border border-border bg-popover text-popover-foreground p-1 shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95 duration-100",
          menuClassName,
        )}
      >
        {items.map((item, index) => {
          const isDanger = item.variant === "danger";
          return (
            <button
              key={index}
              role="menuitem"
              type="button"
              disabled={item.disabled}
              onClick={async (e) => {
                e.stopPropagation();
                closeMenu();
                await item.onClick();
              }}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                isDanger
                  ? "text-destructive hover:bg-destructive/15 hover:text-destructive"
                  : "text-foreground hover:bg-accent hover:text-accent-foreground",
              )}
            >
              {item.icon && <span className="shrink-0 text-current">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    ) : null;

    return (
      <div
        ref={containerRef}
        className="relative inline-block text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          ref={triggerRef}
          type="button"
          onClick={toggleOpen}
          disabled={isLoading}
          aria-label={ariaLabel}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          title={title}
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
            isOpen && "bg-muted text-foreground",
            triggerClassName,
          )}
        >
          {isLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
          ) : (
            triggerIcon || <MoreVertical className="h-4 w-4" />
          )}
        </button>

        {menuNode &&
          (typeof document !== "undefined"
            ? createPortal(menuNode, document.body)
            : menuNode)}
      </div>
    );
  },
);
ActionMenu.displayName = "ActionMenu";
