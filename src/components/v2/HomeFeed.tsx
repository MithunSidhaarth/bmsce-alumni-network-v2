import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Me } from "@/lib/me";
import { blockedIds, listPosts, myReactions, resolvedMap, type PostQuery } from "@/lib/posts";
import { alumniLine } from "@/lib/alumniLine";
import { pic } from "@/lib/pic";
import { getBlogEnabled } from "@/lib/settings";
import type { NoticeCard, PostKind } from "@/lib/types";
import { seeded, stampDate, timeAgo } from "@/lib/format";
import Avatar from "./Avatar";
import Composer from "./Composer";
import Icon from "./Icon";
import PostCard from "./PostCard";
import EmptyState from "./EmptyState";
import EventStub from "./EventStub";
import LiveFeedPin from "./LiveFeedPin";
import StarterPrompts from "./StarterPrompts";
import TransitionLink from "./vt/TransitionLink";
import { profileRows } from "@/lib/profileRows";

const FILTERS: { key: string; label: string }[] = [
  { key: "all", label: "Everything" },
  { key: "chapters", label: "My chapters" },
  { key: "announcement", label: "Announcements" },
  { key: "achievement", label: "Achievements" },
  { key: "memory", label: "Memories" },
  { key: "discussion", label: "Discussions" },
  { key: "asks", label: "Asks and offers" },
];

const PAGE = 15;
const WINDOW = 90;

function greeting() {
  const hour = Number(
    new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false })
  );
  if (hour < 5) return "Up late";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default async function HomeFeed({
  supabase,
  me,
  show,
  count,
}: {
  supabase: SupabaseClient;
  me: Me;
  show: string;
  count: number;
}) {
  const isAdmin = me.role === "admin";
  const verified = me.verification_status === "verified" || isAdmin;
  const filter = FILTERS.some((f) => f.key === show) ? show : "all";
  // ?n= grows by PAGE with each "Show older posts". Up to WINDOW posts stay on
  // the page; past that the window slides back in time so the feed never
  // dead-ends, while each page stays a bounded size.
  const wanted = Math.min(Math.max(count, PAGE), 5000);
  const limit = Math.min(wanted, WINDOW);
  const offset = wanted - limit;

  const { data: memberships } = await supabase
    .from("chapter_members")
    .select("role, status, chapter:chapters(id, name, slug)")
    .eq("profile_id", me.id)
    .eq("status", "active");
  const myChapters = (memberships ?? [])
    .map((m) => ({ role: m.role as string, ...(Array.isArray(m.chapter) ? m.chapter[0] : m.chapter) }))
    .filter((c): c is { role: string; id: string; name: string; slug: string } => Boolean(c?.id));

  const query: PostQuery = { scope: "feed", limit: limit + 1, offset };
  if (filter === "chapters") query.chapterIds = myChapters.map((c) => c.id);
  else if (filter === "asks") query.kinds = ["ask", "offer"];
  else if (filter !== "all") query.kind = filter as PostKind;
  const skipFeed = filter === "chapters" && myChapters.length === 0;

  const now = new Date().toISOString();
  const blogEnabled = await getBlogEnabled();
  const [posts, pinnedRaw, events, articles, board, activity, people, mine, blocked] = await Promise.all([
    verified && !skipFeed ? listPosts(supabase, query) : Promise.resolve([]),
    verified
      ? supabase
          .from("posts")
          .select("id, title, body, kind, created_at, author_id, chapter_id, chapter:chapters(name)")
          .eq("is_pinned", true)
          .is("chapter_id", null) // a chapter's pins stay in the chapter
          .order("pinned_at", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] }),
    supabase
      .from("events")
      .select("id, title, event_date, location")
      .gte("event_date", now)
      .order("event_date")
      .limit(3),
    blogEnabled
      ? supabase
          .from("articles")
          .select("slug, title, category, reading_minutes, cover_url")
          .eq("status", "published")
          .order("is_featured", { ascending: false })
          .order("published_at", { ascending: false })
          .limit(3)
      : Promise.resolve({ data: [] }),
    supabase.rpc("noticeboard_feed", { p_limit: 3 }),
    supabase
      .from("notifications")
      .select("id, title, link, created_at, read_at")
      .order("created_at", { ascending: false })
      .limit(4),
    verified ? supabase.rpc("people_you_may_know", { p_limit: 4 }) : Promise.resolve({ data: [] }),
    profileRows(supabase)
      .eq("id", me.id)
      .select("photo_url, bio, job_title, company, current_city, skills, usn, passing_out_date, graduation_year")
      .maybeSingle(),
    blockedIds(supabase, me.id),
  ]);
  // The pinned strip: network-wide pins, plus pins in the member's own
  // chapters (a city lead's pin is for that city, not for everyone).
  const myChapterIds = new Set(myChapters.map((c) => c.id));
  const pinned = {
    data: ((pinnedRaw.data ?? []) as { id: string; title: string | null; body: string; kind: string; created_at: string; author_id: string | null; chapter_id: string | null; chapter: { name: string } | { name: string }[] | null }[])
      .filter((p) => (!p.chapter_id || myChapterIds.has(p.chapter_id)) && !(p.author_id && blocked.has(p.author_id)))
      .slice(0, 3),
  };

  // What is still missing from the member's own profile, most useful first.
  const profile = mine.data;
  const isStudent = me.user_type === "student";
  const steps: { label: string; done: boolean }[] = profile
    ? [
        { label: "Add a photo", done: Boolean(profile.photo_url) },
        // Students have no employer yet; their form asks what they are looking for instead.
        ...(isStudent
          ? [{ label: "Say what you are looking for", done: Boolean(profile.bio?.trim()) }]
          : [
              { label: "Say where you work", done: Boolean(profile.job_title || profile.company) },
              { label: "Write a line about yourself", done: Boolean(profile.bio?.trim()) },
            ]),
        { label: "Add your city", done: Boolean(profile.current_city) },
        { label: "List a few skills", done: (profile.skills ?? []).length > 0 },
        { label: "Join a chapter", done: myChapters.length > 0 },
        { label: "Add your college ID number", done: Boolean(profile.usn) },
      ]
    : [];
  const stepsDone = steps.filter((s) => s.done).length;
  const nextStep = steps.find((s) => !s.done);
  const suggestions = ((people.data ?? []) as {
    id: string;
    full_name: string;
    photo_url: string | null;
    graduation_year: number | null;
    branch: string | null;
    reasons: string[];
  }[]);

  const hasMore = posts.length > limit;
  // Posts by members you have blocked are left out. On the "all" view a pinned
  // post already shows in the Pinned strip, so drop it from the inline list to
  // avoid rendering the same card twice.
  const pinnedInStrip = filter === "all" ? new Set((pinned.data ?? []).map((p) => p.id)) : new Set<string>();
  const visible = posts
    .slice(0, limit)
    .filter((p) => !(p.author_id && blocked.has(p.author_id)) && !pinnedInStrip.has(p.id));
  const [reactions, resolved] = await Promise.all([
    myReactions(supabase, me.id, visible.map((p) => p.id)),
    resolvedMap(supabase, visible),
  ]);
  // An empty feed suggests people from the member's own batch.
  const myYear = (profile?.graduation_year as number | null | undefined) ?? null;
  const batchmates =
    verified && visible.length === 0 && filter === "all" && myYear
      ? ((
          await supabase
            .from("profiles")
            .select("id, full_name, photo_url, user_type, graduation_year, branch")
            .eq("graduation_year", myYear)
            .eq("verification_status", "verified")
            .is("suspended_at", null)
            .neq("id", me.id)
            .order("full_name")
            .limit(6)
        ).data ?? []).filter((p) => !blocked.has(p.id as string))
      : [];
  const viewer = { id: me.id, isAdmin, leadOf: myChapters.filter((c) => c.role === "lead").map((c) => c.id) };
  const kinds: PostKind[] = ["post", "memory", "achievement", "discussion", "ask", "offer", ...(isAdmin ? (["announcement"] as PostKind[]) : [])];
  const first = (me.full_name ?? "").trim().split(/\s+/)[0];
  const cards = (board.data as NoticeCard[] | null) ?? [];

  return (
    <div className="mx-auto grid max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-8 px-4 pb-16 pt-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_19.5rem]">
      <div className="min-w-0">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="label-mono text-ink/70">{stampDate(now)}</p>
            <h1 className="mt-2 font-display text-[clamp(1.9rem,5vw,2.9rem)] leading-[0.98]">
              {greeting()}
              {first ? <>, <span className="serif-accent hl">{first}</span></> : null}.
            </h1>
          </div>
        </header>

        {!verified && (
          <div className="stickynote mb-6 max-w-xl px-5 py-4" style={{ ["--note" as string]: "#ffffff" }}>
            <p className="font-display text-lg font-bold">
              {me.verification_status === "rejected" ? "Your registration was not approved" : "Your account is waiting for review"}
            </p>
            <p className="mt-1 text-sm text-ink/75">
              An admin verifies every alum before the feed, the forum and messages open up. You can
              finish your profile and browse events, the blog and The Wall in the meantime.
            </p>
            <Link href="/profile" className="btn btn-sm mt-3">
              Go to your profile
            </Link>
          </div>
        )}

        {verified && (
          <>
            <Composer me={me} userId={me.id} kinds={kinds} defaultKind="post" />

            <nav aria-label="Filter the feed" className="-mx-4 my-5 flex gap-1.5 overflow-x-auto px-4 no-scrollbar md:mx-0 md:px-0">
              {FILTERS.map((f) => (
                <Link
                  key={f.key}
                  href={f.key === "all" ? "/" : `/?show=${f.key}`}
                  aria-current={filter === f.key ? "page" : undefined}
                  className="chip"
                  scroll={false}
                >
                  {f.label}
                </Link>
              ))}
            </nav>

            {filter === "all" && (pinned.data?.length ?? 0) > 0 && (
              <section aria-label="Pinned" className="mb-6 grid gap-4 sm:grid-cols-2">
                {pinned.data!.map((p, i) => {
                  const chapter = Array.isArray(p.chapter) ? p.chapter[0] : p.chapter;
                  return (
                    <TransitionLink
                      key={p.id}
                      href={`/community/${p.id}`}
                      vtName={`post-${p.id}`}
                      className="stickynote pinned block px-5 pb-4 pt-6 motion-ok:animate-[var(--animate-pin-drop)]"
                      style={{
                        ["--tilt" as string]: `${((seeded(p.id) - 0.5) * 3).toFixed(2)}deg`,
                        ["--note" as string]: ["#dadde2", "#ffffff", "#dadde2"][i % 3],
                      }}
                    >
                      <span className="pin" aria-hidden="true" />
                      <p className="label-mono text-ink/70">Pinned{chapter?.name ? ` · ${chapter.name}` : ""}</p>
                      <p className="mt-2 line-clamp-3 font-display text-lg font-bold leading-snug">
                        {p.title ?? p.body}
                      </p>
                    </TransitionLink>
                  );
                })}
              </section>
            )}

            <LiveFeedPin meId={me.id} />
            <div className="flex flex-col gap-5">
              {visible.map((p, i) => (
                // Each post settles onto the page a beat after the one above.
                <div key={p.id} className="motion-ok:animate-[var(--animate-rise)]" style={{ animationDelay: `${Math.min(i, 8) * 70}ms` }}>
                  <PostCard post={p} viewer={viewer} myReaction={reactions[p.id] ?? null} resolvedAt={resolved[p.id] ?? null} />
                </div>
              ))}
            </div>

            {visible.length === 0 &&
              (skipFeed ? (
                <EmptyState
                  title="You have not joined a chapter yet"
                  body="Chapters are the city and region communities of the Network. Join one and its posts show up here."
                  action={{ href: "/chapters", label: "Find your chapter" }}
                />
              ) : offset > 0 ? (
                <EmptyState
                  title="That's everything"
                  body="There are no older posts to show."
                  action={{ href: filter === "all" ? "/" : `/?show=${filter}`, label: "Back to the newest" }}
                />
              ) : (
                <EmptyState
                  title={filter === "all" ? "The feed is a blank page" : filter === "chapters" ? "Your chapters are quiet" : "Nothing here yet"}
                  body={
                    filter === "all"
                      ? "Nobody has posted yet, which makes this the best moment to say hello. Pick one to start:"
                      : filter === "chapters"
                      ? "Nobody has posted in your chapters yet. Start something."
                      : "No posts of this kind so far. Yours could be the first."
                  }
                >
                  {filter === "all" && <StarterPrompts />}
                </EmptyState>
              ))}

            {batchmates.length > 0 && (
              <section aria-labelledby="batch-title" className="mt-8">
                <h2 id="batch-title" className="font-display text-xl">
                  People from your batch
                </h2>
                <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                  {batchmates.map((b) => (
                    <li key={b.id as string}>
                      <Link href={`/directory/${b.id}`} className="sheet flex items-center gap-3 px-4 py-3 hover:border-ink/40">
                        <Avatar name={b.full_name as string | null} src={b.photo_url as string | null} size={40} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{(b.full_name as string | null) ?? "Member"}</span>
                          <span className="block truncate text-sm text-ink/75">{alumniLine(b as { user_type: string; graduation_year: number | null; branch: string | null })}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {(hasMore || offset > 0) && (
              <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
                {hasMore && (
                  <Link
                    href={`/?${filter === "all" ? "" : `show=${filter}&`}n=${wanted + PAGE}`}
                    scroll={false}
                    className="btn btn-ghost"
                  >
                    Show older posts
                  </Link>
                )}
                {offset > 0 && (
                  <Link href={filter === "all" ? "/" : `/?show=${filter}`} className="btn btn-ghost">
                    Back to the newest
                  </Link>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ---- Context column ---- */}
      <aside className="flex min-w-0 flex-col gap-8 lg:sticky lg:top-[calc(var(--topbar)+1.5rem)] lg:max-h-[calc(100vh-var(--topbar)-3rem)] lg:overflow-y-auto lg:pb-4 no-scrollbar">
        {nextStep && (
          <section aria-labelledby="side-profile" className="sheet px-5 pb-5 pt-4">
            <h2 id="side-profile" className="label-mono flex items-center justify-between text-ink/70">
              Your profile
              <span className="font-mono normal-case tracking-normal text-ink">
                {stepsDone} of {steps.length}
              </span>
            </h2>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-ink/10"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={steps.length}
              aria-valuenow={stepsDone}
              aria-label="Profile completeness"
            >
              <div className="h-full rounded-full bg-forest" style={{ width: `${(stepsDone / steps.length) * 100}%` }} />
            </div>
            <p className="mt-3 text-sm text-ink/75">Next: {nextStep.label.toLowerCase()}.</p>
            <Link href={nextStep.label === "Join a chapter" ? "/chapters" : "/profile/edit"} className="btn btn-sm mt-3">
              {nextStep.label}
            </Link>
          </section>
        )}

        {isStudent && profile?.passing_out_date && (
          <section aria-labelledby="side-student" className="stickynote px-5 py-4" style={{ ["--note" as string]: "#dadde2" }}>
            <h2 id="side-student" className="label-mono text-ink/70">
              Student account
            </h2>
            <p className="mt-2 text-sm leading-relaxed">
              You pass out on{" "}
              <strong>
                {new Date(`${profile.passing_out_date}T00:00:00+05:30`).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" })}
              </strong>
              . After that your account becomes an alumni account on its own: nothing to fill in.
            </p>
          </section>
        )}

        {suggestions.length > 0 && (
          <section aria-labelledby="side-people">
            <h2 id="side-people" className="label-mono mb-3 flex items-center justify-between text-ink/70">
              People you may know
              <Link href="/directory" className="normal-case tracking-normal text-forest underline">
                Everyone
              </Link>
            </h2>
            <ul className="flex flex-col gap-3">
              {suggestions.map((s) => (
                <li key={s.id}>
                  <Link href={`/directory/${s.id}`} className="group flex items-center gap-3">
                    <Avatar name={s.full_name} src={s.photo_url} size={40} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold group-hover:underline">{s.full_name}</span>
                      <span className="block truncate text-sm text-ink/75">{s.reasons.join(" · ")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="side-wall">
          <Link href="/noticeboard" className="board group block overflow-hidden rounded-box px-5 pb-5 pt-4">
            <p id="side-wall" className="flex items-center justify-between font-display text-xl font-extrabold text-ivory">
              The Wall
              <Icon name="arrow" className="h-5 w-5 transition-transform group-hover:translate-x-1" />
            </p>
            <div className="mt-4 flex gap-3">
              {cards.length === 0 && (
                <p className="rounded-sm bg-paper px-3 py-2 text-sm text-ink/70">Nothing pinned yet.</p>
              )}
              {cards.slice(0, 3).map((c, i) => {
                const img = c.instagram?.image ?? c.photo?.thumb ?? c.event?.image ?? c.image ?? c.post?.media?.[0];
                return (
                  <div
                    key={c.id}
                    className="relative w-1/3 rounded-print bg-white p-1.5 pb-4 shadow-[0_6px_10px_-6px_rgb(0_0_0/0.5)]"
                    style={{ transform: `rotate(${[-4, 3, -2][i]}deg)` }}
                  >
                    {img ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img {...pic(img, "6rem")} alt="A photo pinned to The Wall" loading="lazy" className="aspect-square w-full object-cover" />
                    ) : (
                      <p className="flex aspect-square items-center p-1 text-xs font-semibold leading-tight">
                        {(c.title ?? c.post?.title ?? c.post?.body ?? c.event?.title ?? "").slice(0, 60)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </Link>
        </section>

        <section aria-labelledby="side-events">
          <h2 id="side-events" className="label-mono mb-3 flex items-center justify-between text-ink/70">
            Coming up
            <Link href="/events" className="normal-case tracking-normal text-forest underline">
              All events
            </Link>
          </h2>
          {(events.data ?? []).length === 0 ? (
            <p className="text-sm text-ink/70">No events on the calendar right now.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {events.data!.map((e) => (
                <li key={e.id}>
                  <EventStub id={e.id} title={e.title} date={e.event_date} location={e.location} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="side-chapters">
          <h2 id="side-chapters" className="label-mono mb-3 flex items-center justify-between text-ink/70">
            Your chapters
            <Link href="/chapters" className="normal-case tracking-normal text-forest underline">
              Browse
            </Link>
          </h2>
          {myChapters.length === 0 ? (
            <p className="text-sm text-ink/70">
              You are not in a chapter yet.{" "}
              <Link href="/chapters" className="font-semibold text-forest underline">
                Find your city
              </Link>
              .
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {myChapters.map((c) => (
                <li key={c.id}>
                  <Link href={`/chapters/${c.slug}`} className="chip">
                    <Icon name="map" className="h-4 w-4" />
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {(articles.data ?? []).length > 0 && (
          <section aria-labelledby="side-blog">
            <h2 id="side-blog" className="label-mono mb-3 flex items-center justify-between text-ink/70">
              From Blog &amp; Insights
              <Link href="/blog" className="normal-case tracking-normal text-forest underline">
                Read
              </Link>
            </h2>
            <ul className="flex flex-col divide-y divide-ink/10 border-y border-ink/10">
              {articles.data!.map((a) => (
                <li key={a.slug}>
                  <Link href={`/blog/${a.slug}`} className="group block py-3">
                    <p className="label-mono text-tangerine">{a.category}</p>
                    <p className="mt-1 font-serif text-[1.05rem] leading-snug group-hover:underline">{a.title}</p>
                    <p className="mt-1 text-sm text-ink/75">{a.reading_minutes} min read</p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(activity.data ?? []).length > 0 && (
          <section aria-labelledby="side-activity">
            <h2 id="side-activity" className="label-mono mb-3 flex items-center justify-between text-ink/70">
              Recent activity
              <Link href="/notifications" className="normal-case tracking-normal text-forest underline">
                See all
              </Link>
            </h2>
            <ul className="flex flex-col gap-2.5">
              {activity.data!.map((n) => (
                <li key={n.id} className="flex gap-2 text-sm leading-snug">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${n.read_at ? "bg-ink/20" : "bg-tangerine"}`} />
                  <Link href={n.link ?? "/notifications"} className="underline">
                    {n.title} <span className="text-ink/70">· {timeAgo(n.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}
