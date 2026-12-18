import Image from "next/image";
import Link from "next/link";
import type { Post, ReactionKind } from "@/lib/types";
import { KIND_LABEL } from "@/lib/posts";
import { seeded, timeAgo } from "@/lib/format";
import Avatar from "./Avatar";
import Icon from "./Icon";
import Poll from "./Poll";
import PostActions from "./PostActions";
import RichText from "./RichText";
import TransitionLink from "./vt/TransitionLink";
import ClampedBody from "./ClampedBody";
import { alumniLine } from "@/lib/alumniLine";

export type Viewer = { id: string; isAdmin: boolean; leadOf?: string[] };

// Each kind of post is a different piece of paper, so the feed reads like a
// pinboard of mixed things rather than a column of identical cards.
const STAMP: Record<Post["kind"], string> = {
  post: "",
  discussion: "text-forest",
  announcement: "text-tangerine",
  achievement: "border-blue bg-blue text-white",
  memory: "text-violet",
  ask: "border-ink bg-ink text-ivory",
  offer: "border-forest bg-forest text-ivory",
};

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function byline(post: Post) {
  return post.author ? alumniLine(post.author) : "Former member";
}

// Uploads live in Supabase Storage, which next.config.ts allows for
// next/image (resized, modern formats, lazy). Anything else, such as an old
// row with a foreign URL, falls back to a plain <img> so it cannot crash the page.
const STORAGE = `${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}/storage/v1/object/public/`;

function Pic({ src, alt, sizes, className }: { src: string; alt: string; sizes: string; className: string }) {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && src.startsWith(STORAGE)) {
    return <Image src={src} alt={alt} width={1200} height={1200} sizes={sizes} className={`h-auto ${className}`} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading="lazy" className={`h-auto ${className}`} />;
}

function Media({ media, polaroid }: { media: string[]; polaroid: boolean }) {
  if (media.length === 0) return null;
  if (polaroid) {
    return (
      <div className="mb-4 rounded-print bg-white p-2 pb-3 shadow-[0_1px_3px_rgb(33_37_41/0.18)]">
        <Pic
          src={media[0]}
          alt="Photo attached to this post"
          sizes="(max-width: 768px) 100vw, 720px"
          className="block max-h-[36rem] w-full object-contain"
        />
        {media.length > 1 && (
          <div className="mt-2 grid grid-cols-4 gap-2">
            {media.slice(1, 5).map((m) => (
              <Pic key={m} src={m} alt="Another photo attached to this post" sizes="180px" className="aspect-square w-full object-cover" />
            ))}
          </div>
        )}
      </div>
    );
  }
  const cols = media.length === 1 ? "grid-cols-1" : "grid-cols-2";
  return (
    <div className={`mt-4 grid gap-1.5 overflow-hidden rounded-lg ${cols}`}>
      {media.slice(0, 4).map((m, i) => (
        <Pic
          key={m}
          src={m}
          alt={`Photo ${i + 1} attached to this post`}
          sizes={media.length === 1 || (media.length === 3 && i === 0) ? "(max-width: 768px) 100vw, 720px" : "(max-width: 768px) 50vw, 360px"}
          className={`w-full object-cover ${media.length === 1 ? "max-h-[30rem]" : "aspect-square"} ${
            media.length === 3 && i === 0 ? "col-span-2 aspect-[2/1]" : ""
          }`}
        />
      ))}
    </div>
  );
}

export default function PostCard({
  post,
  viewer,
  myReaction,
  full = false,
  resolvedAt = null,
}: {
  post: Post;
  viewer: Viewer;
  myReaction: ReactionKind | null;
  /** The thread page shows the whole body; lists clamp it. */
  full?: boolean;
  /** Asks and offers: when the author marked it answered or filled. */
  resolvedAt?: string | null;
}) {
  const href = `/community/${post.id}`;
  const isMemory = post.kind === "memory";
  const tilt = isMemory ? (seeded(post.id) - 0.5) * 1.6 : 0;
  const canModerate = viewer.isAdmin || (post.chapter_id ? (viewer.leadOf ?? []).includes(post.chapter_id) : false);
  // A first guess at whether six lines cut the text (ClampedBody measures).
  const long = post.body.length > 280 || post.body.split("\n").length > 6;
  const isAsk = post.kind === "ask" || post.kind === "offer";
  const resolvedWord = post.kind === "offer" ? "Filled" : "Answered";
  // Deleting from the post's own page goes back to where it was listed.
  const afterDelete = full ? (post.chapter ? `/chapters/${post.chapter.slug}` : "/") : undefined;
  const vtName = `post-${post.id}`;

  return (
    <article
      className={`sheet px-5 pb-3 pt-5 sm:px-6 ${post.kind === "discussion" ? "sheet-ruled" : ""} ${post.kind === "ask" || post.kind === "offer" ? "sheet-kraft" : ""} ${
        post.is_hidden ? "opacity-60" : ""
      }`}
      // On the thread page this is what a clicked card grows into.
      data-vt={full ? vtName : undefined}
      style={{ ...(tilt ? { transform: `rotate(${tilt.toFixed(2)}deg)` } : {}), ...(full ? { viewTransitionName: vtName } : {}) }}
    >
      {post.kind === "announcement" && <span className="tape tape-left" aria-hidden="true" />}
      {post.kind === "achievement" && (
        // Clipped to the card's corners, so the strip follows the curve.
        <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]" aria-hidden="true">
          <span className="absolute inset-y-0 left-0 w-1.5 bg-lime" />
        </span>
      )}
      {post.is_pinned && <span className="pin" aria-hidden="true" />}

      <header className="flex items-start gap-3">
        {post.author ? (
          <Link href={`/directory/${post.author.id}`} className="shrink-0" aria-label={post.author.full_name ?? "Member"}>
            <Avatar name={post.author.full_name} src={post.author.photo_url} size={42} />
          </Link>
        ) : (
          <Avatar name={null} size={42} />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 text-[0.9375rem] leading-tight">
            {post.author ? (
              <Link href={`/directory/${post.author.id}`} className="font-semibold underline">
                {post.author.full_name ?? "Member"}
              </Link>
            ) : (
              <span className="font-semibold text-ink/70">Former member</span>
            )}
            {post.chapter && (
              <Link href={`/chapters/${post.chapter.slug}`} className="text-sm text-ink/70 hover:text-ink underline">
                in {post.chapter.name}
              </Link>
            )}
          </p>
          <p className="mt-1 text-sm text-ink/75">
            {byline(post)} ·{" "}
            <TransitionLink href={href} vtName={vtName} source="article" className="underline">
              <time dateTime={post.created_at}>{timeAgo(post.created_at)}</time>
            </TransitionLink>
            {post.updated_at && " · edited"}
            {post.is_hidden && " · hidden by a moderator"}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {post.kind !== "post" && <span className={`stamp mt-0.5 ${STAMP[post.kind]}`}>{KIND_LABEL[post.kind]}</span>}
          {isAsk && resolvedAt && (
            <span className="stamp border-forest text-forest">
              <Icon name="check" className="h-3.5 w-3.5" /> {resolvedWord}
            </span>
          )}
        </div>
      </header>

      <div className="mt-4">
        {isMemory && <Media media={post.media} polaroid />}
        {post.title && (
          <h2 className="font-display text-[1.35rem] leading-[1.12] sm:text-2xl">
            {full ? post.title : <TransitionLink href={href} vtName={vtName} source="article" className="underline">{post.title}</TransitionLink>}
          </h2>
        )}
        {full ? (
          <p className={`whitespace-pre-wrap break-words text-[0.9688rem] leading-relaxed text-ink/90 ${post.title ? "mt-2" : ""}`}>
            <RichText text={post.body} mentions={post.mentions} />
          </p>
        ) : (
          <ClampedBody
            href={href}
            vtName={vtName}
            guess={long}
            className={`whitespace-pre-wrap break-words text-[0.9688rem] leading-relaxed text-ink/90 ${post.title ? "mt-2" : ""}`}
          >
            <RichText text={post.body} mentions={post.mentions} />
          </ClampedBody>
        )}
        {post.poll_options && <Poll postId={post.id} options={post.poll_options} counts={post.poll_counts} canVote={!post.is_hidden} />}
        {/* The stored card is only shown while its link is still in the text. */}
        {post.link_preview && post.body.includes(post.link_preview.url) && (
          <a
            href={post.link_preview.url}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            className="mt-4 flex items-start gap-3 rounded-md border border-ink/15 bg-ivory/60 px-4 py-3 transition-colors hover:border-ink/45"
          >
            <Icon name="link" className="mt-0.5 h-4 w-4 text-ink/70" />
            <span className="min-w-0">
              <span className="label-mono block truncate text-ink/70">
                {post.link_preview.site ?? hostOf(post.link_preview.url)}
              </span>
              <span className="mt-1 line-clamp-2 font-semibold leading-snug">{post.link_preview.title}</span>
              {post.link_preview.description && (
                <span className="mt-1 line-clamp-2 text-sm text-ink/70">{post.link_preview.description}</span>
              )}
            </span>
          </a>
        )}
        {!isMemory && <Media media={post.media} polaroid={false} />}
        {post.tags.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {post.tags.map((t) => (
              <li key={t}>
                <span className="label-mono rounded-sm bg-ink/[0.06] px-2 py-1 text-ink/70">{t}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <PostActions
        postId={post.id}
        href={href}
        reactionCount={post.reaction_count}
        commentCount={post.comment_count}
        myReaction={myReaction}
        isOwn={post.author_id === viewer.id}
        canModerate={canModerate}
        isAdmin={viewer.isAdmin}
        isPinned={post.is_pinned}
        isHidden={post.is_hidden}
        kind={post.kind}
        title={post.title}
        body={post.body}
        createdAt={post.created_at}
        afterDelete={afterDelete}
        resolved={isAsk ? Boolean(resolvedAt) : null}
      />
    </article>
  );
}
