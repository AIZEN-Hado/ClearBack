import { SiteHeader } from "../components/SiteHeader";
import { LinkButton } from "../components/ui";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid max-w-[600px] gap-4 px-[18px] py-20 text-center">
        <h1 className="text-[40px] font-extrabold">Page not found</h1>
        <p className="m-0 text-muted">That link doesn't go anywhere. Try the home page.</p>
        <div><LinkButton to="/" variant="primary">Go home</LinkButton></div>
      </main>
    </>
  );
}
