import type { ReactNode } from "react";

/** Shared editorial module heading; surrounding page owns descriptions and primary actions. */
export default function WorkspaceHeading({
  section,
  children,
}: {
  section: string;
  children: ReactNode;
}) {
  return (
    <div className="workspace-heading">
      <p className="workspace-eyebrow">
        <span aria-hidden="true" />
        {section}
      </p>
      <h1>{children}</h1>
    </div>
  );
}
