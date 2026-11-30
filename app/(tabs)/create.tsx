import { LoadingView } from "../../lib/components";

/**
 * Placeholder for the Create tab. The tab button never shows this screen —
 * the tabs layout intercepts the press and opens the composer (/post/new).
 * It renders the branded loading state (not a bare black view) so that if
 * it is ever painted for a frame during navigation, it doesn't read as a
 * dead black screen.
 */
export default function CreateTabPlaceholder() {
  return <LoadingView label="Opening the composer…" />;
}
