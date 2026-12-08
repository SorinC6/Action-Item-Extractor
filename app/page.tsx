import Workspace from "./workspace";

export default function HomePage() {
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M12 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h12a1.5 1.5 0 0 0 1.5-1.5v-6" />
              <path d="m11.5 10.5 2.5 2.5 5.5-6M8 15.5h3" />
            </svg>
          </span>
          <span className="brand-name">Meeting Follow-up</span>
        </div>
      </header>
      <main className="main">
        <div className="intro">
          <h1>Meeting action items</h1>
          <p>Review tasks against the original notes, then draft a follow-up.</p>
        </div>
        <Workspace />
      </main>
    </>
  );
}
