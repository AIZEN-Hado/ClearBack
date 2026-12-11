import { SiteHeader } from "../components/SiteHeader";
import { LinkButton } from "../components/ui";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid max-w-[37.5rem] gap-4 px-[var(--gutter)] py-20 text-center">
        <h1 className="text-[2.5rem] font-extrabold">Page not found</h1>
        <p className="m-0 text-muted">That link doesn't go anywhere. Try the home page.</p>
        <div><LinkButton to="/" variant="primary">Go home</LinkButton></div>
      </main>
    </>
  );
}
