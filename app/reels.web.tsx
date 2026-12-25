import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { apiFetch, type FeedPost } from "../lib/api";
import { EmptyView, ErrorView, LoadingView } from "../lib/components";
import { ReelPage, ReelsHeader } from "../lib/ReelPage";
import { theme } from "../lib/theme";

/**
 * Reels viewer — WEB implementation.
 *
 * The RN FlatList pager used previously does not respond to mouse-wheel
 * or drag scrolling in a browser (only keyboard paging worked), and any
 * height mismatch left a sliver of the previous reel visible. So on web
 * the scroller is a plain CSS scroll-snap container: native overflow
 * scrolling (wheel, drag, touch all work), `scroll-snap-type: y
 * mandatory`, and every child exactly 100% of the container height with
 * `scroll-snap-align: start` — pages land flush, no sliver, no gaps.
 */
export default function ReelsWeb() {
  const query = useQuery({
    queryKey: ["reels"],
    queryFn: () => apiFetch<{ posts: FeedPost[] }>("/api/reels"),
  });
  const posts = useMemo(() => query.data?.posts ?? [], [query.data]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  // Track which page is (mostly) on screen so its entrance animation
  // plays when the user arrives at it, not all at page load.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || posts.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = (entry.target as HTMLElement).dataset.postId;
            if (id) setActiveId(id);
          }
        }
      },
      { root, threshold: 0.6 },
    );
    Array.from(root.children).forEach((child) => observer.observe(child));
    return () => observer.disconnect();
  }, [posts]);

  return (
    <View style={styles.screen}>
      {query.isPending ? (
        <LoadingView label="Loading reels…" />
      ) : query.isError ? (
        <ErrorView
          message={(query.error as Error).message}
          onRetry={() => query.refetch()}
        />
      ) : posts.length === 0 ? (
        <EmptyView message="No confessions to watch yet." />
      ) : (
        <>
          <style>
            {`.crush-reels-scroll{scrollbar-width:none;-ms-overflow-style:none}` +
              `.crush-reels-scroll::-webkit-scrollbar{display:none}`}
          </style>
          <div
            ref={scrollRef}
            className="crush-reels-scroll"
            style={{
              height: "100%",
              overflowY: "auto",
              scrollSnapType: "y mandatory",
              WebkitOverflowScrolling: "touch",
            }}
          >
            {posts.map((post, index) => (
              <div
                key={post.id}
                data-post-id={post.id}
                style={{
                  height: "100%",
                  scrollSnapAlign: "start",
                  scrollSnapStop: "always",
                }}
              >
                <ReelPage
                  post={post}
                  height="100%"
                  width="100%"
                  active={
                    activeId ? activeId === post.id : index === 0
                  }
                />
              </div>
            ))}
          </div>
        </>
      )}

      <ReelsHeader />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
});
