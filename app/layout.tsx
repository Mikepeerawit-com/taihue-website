// Only here so that app/not-found.tsx can be used: Next.js needs a shared layout for it.
// Each page's <html> and <body> come from (root)/layout.tsx, [lang]/layout.tsx or not-found.tsx.
export default function SharedLayout({ children }: { children: React.ReactNode }) {
  return children;
}
