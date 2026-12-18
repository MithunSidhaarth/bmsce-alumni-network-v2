"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/reportError";

// Last-resort boundary: it catches errors in the root layout itself, so it
// replaces <html> and <body> and cannot rely on the site's stylesheet or
// fonts. Plain inline styles in the brand colours keep it readable.
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportError(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#ffffff",
          color: "#212529",
          fontFamily: '"Helvetica Neue", Arial, sans-serif',
          padding: "1.5rem",
        }}
      >
        <main style={{ maxWidth: "28rem", textAlign: "center" }}>
          <p style={{ margin: 0, fontSize: "0.75rem", letterSpacing: "0.2em", textTransform: "uppercase", color: "#50555b" }}>
            BMSCE Alumni Network
          </p>
          <h1 style={{ margin: "0.75rem 0 0", fontSize: "1.75rem", lineHeight: 1.15 }}>Something went wrong</h1>
          <p style={{ margin: "0.75rem 0 0", lineHeight: 1.5, color: "#50555b" }}>
            The page could not load. Try again, or come back in a minute.
          </p>
          <div style={{ marginTop: "1.5rem", display: "flex", gap: "0.5rem", justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                minHeight: "2.75rem",
                padding: "0.6rem 1.15rem",
                borderRadius: "999px",
                border: "1.5px solid #016ed2",
                background: "#016ed2",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "0.875rem",
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            {/* A full page load, not a client navigation: the app shell itself failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                minHeight: "2.75rem",
                padding: "0 1.15rem",
                borderRadius: "999px",
                border: "1.5px solid rgb(33 37 41 / 0.3)",
                color: "#212529",
                fontWeight: 600,
                fontSize: "0.875rem",
                textDecoration: "none",
              }}
            >
              Go to the home page
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
