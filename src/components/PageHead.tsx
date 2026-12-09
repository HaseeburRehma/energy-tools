import { LockIcon } from "./Icons";

/** Title, one-paragraph lead and the privacy line that every tool page starts with. */
export default function PageHead({ title, lead, privacy = "Your file is read on this device and never uploaded.", children }: { title: string; lead: React.ReactNode; privacy?: string; children?: React.ReactNode }) {
  return (
    <div className="pagehead">
      <div className="pagehead-top">
        <h1>{title}</h1>
        {children}
      </div>
      <p className="lead">{lead}</p>
      <p className="private"><LockIcon /> {privacy}</p>
    </div>
  );
}
