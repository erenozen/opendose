// ExternalLink: a link to another site, opened in a new tab and marked
// as such: a "↗" after the text for the eye, "(opens in a new tab)" for
// screen readers (content.md, "Links"). Links inside OpenDose (a dialog,
// a sheet) are buttons, never this.
//
//   <ExternalLink href={FORMAT_DOC}>The project file format</ExternalLink>
import type { ReactNode } from "react";
import "./ExternalLink.css";

export function ExternalLink({ href, className, children }: {
  href: string; className?: string; children: ReactNode;
}) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className={`ui-external${className ? ` ${className}` : ""}`}>
      {children}
      <span className="ui-external-mark" aria-hidden="true">↗</span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
