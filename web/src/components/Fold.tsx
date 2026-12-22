import { useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import "./fold.css";

/** The fold in the simple view; in the full view, what it holds as is. */
export function MaybeFold({ on, ...props }: { on: boolean } & Parameters<typeof Fold>[0]) {
  return on ? <Fold {...props} /> : <>{props.children}</>;
}

/**
 * A labelled fold of the Simple view (app/simpleView.ts): what it holds
 * stays mounted and one press away. `startOpen` decides until the user
 * presses it. Printing opens it, so paper has what the full view prints.
 */
export default function Fold({ title, detail, startOpen = false, className = "", children }: {
  title: string;
  /** What is inside right now ("Unpaired t test", "PNG, 800 × 600 px"). */
  detail?: ReactNode;
  startOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  const open = chosen ?? startOpen;
  return (
    <details className={`fold ${className}`} open={open || printing}>
      <summary onClick={(e) => { e.preventDefault(); setChosen(!open); }}>
        <span className="fold-title">{title}</span>
        {detail && <span className="fold-detail">{detail}</span>}
      </summary>
      {children}
    </details>
  );
}
