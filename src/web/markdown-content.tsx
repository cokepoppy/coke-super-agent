import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const components: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
};

/** Render untrusted agent text as Markdown without enabling embedded HTML. */
export function MarkdownContent({ children, className }: { children: string; className?: string }) {
  return <div className={['markdown-content', className].filter(Boolean).join(' ')}>
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{children}</ReactMarkdown>
  </div>;
}
