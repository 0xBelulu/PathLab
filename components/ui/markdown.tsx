import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { remarkCjkEmphasis } from "@/lib/client/markdown-cjk";
import { safeLink } from "@/lib/client/safe-link";

export function SafeMarkdown({ text, tableClass }: { text: string; tableClass: string }) {
  return <Markdown remarkPlugins={[remarkGfm, remarkCjkEmphasis]} disallowedElements={["img"]}
    components={{
      a: ({ node: _node, href, children, ...props }) => {
        const url = safeLink(href);
        return url ? <a {...props} href={url} target="_blank" rel="noreferrer">{children}</a> : <>{children}</>;
      },
      table: ({ node: _node, ...props }) => <div className={tableClass}><table {...props} /></div>,
    }}>
    {text}
  </Markdown>;
}
