import { Suspense } from "react";
import { notFound } from "next/navigation";
import Experience from "@/components/experience";
import { Poster } from "@/components/stage";
import { demoEvent } from "@/lib/event";

export default function EventPage({ params }: PageProps<"/e/[slug]">) {
  return (
    <Suspense fallback={<Poster />}>
      <Event params={params} />
    </Suspense>
  );
}

async function Event({ params }: { params: PageProps<"/e/[slug]">["params"] }) {
  const { slug } = await params;
  // ponytail: only the demo event exists until Phase 1 adds the events table + membership check.
  if (slug !== demoEvent.slug) notFound();
  return <Experience />;
}
