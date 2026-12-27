import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import {
  FlatList,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { apiFetch, type FeedPost } from "../lib/api";
import { EmptyView, ErrorView, LoadingView } from "../lib/components";
import { ReelPage, ReelsHeader } from "../lib/ReelPage";
import { theme } from "../lib/theme";

/**
 * Reels-style full-screen vertical pager (native). Consumes /api/reels:
 * real reels (kind='reel') first, then top-hearted confessions. Each page
 * is exactly the measured container height so paging/snap land perfectly.
 * The web build uses app/reels.web.tsx (CSS scroll-snap) instead — the
 * RN FlatList pager does not respond to mouse wheel / drag scrolling in
 * a browser.
 */
export default function Reels() {
  const { height: windowHeight, width } = useWindowDimensions();
  const [pageHeight, setPageHeight] = useState(windowHeight);
  const [activeIndex, setActiveIndex] = useState(0);
  const query = useQuery({
    queryKey: ["reels"],
    queryFn: () => apiFetch<{ posts: FeedPost[] }>("/api/reels"),
  });

  const viewabilityConfig = useMemo(
    () => ({ itemVisiblePercentThreshold: 60 }),
    [],
  );
  const onViewableItemsChanged = useCallback(
    ({
      viewableItems,
    }: {
      viewableItems: { index: number | null | undefined }[];
    }) => {
      const first = viewableItems[0];
      if (first && typeof first.index === "number")
        setActiveIndex(first.index);
    },
    [],
  );

  return (
    <View
      style={styles.screen}
      onLayout={(e) => {
        const h = Math.round(e.nativeEvent.layout.height);
        if (h > 0 && h !== pageHeight) setPageHeight(h);
      }}
    >
      {query.isPending ? (
        <LoadingView label="Loading reels…" />
      ) : query.isError ? (
        <ErrorView
          message={(query.error as Error).message}
          onRetry={() => query.refetch()}
        />
      ) : query.data.posts.length === 0 ? (
        <EmptyView message="No confessions to watch yet." />
      ) : (
        <FlatList
          key={`reels-${pageHeight}`}
          style={styles.list}
          data={query.data.posts}
          keyExtractor={(p) => p.id}
          pagingEnabled
          snapToInterval={pageHeight}
          snapToAlignment="start"
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          getItemLayout={(_, i) => ({
            length: pageHeight,
            offset: pageHeight * i,
            index: i,
          })}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          renderItem={({ item, index }) => (
            <ReelPage
              post={item}
              height={pageHeight}
              width={width}
              active={index === activeIndex}
            />
          )}
        />
      )}

      <ReelsHeader />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  list: { flex: 1 },
});
