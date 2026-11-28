import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Renders a reading unit. Admins write Markdown; raw HTML in the source is not
// rendered (react-markdown's default), so a reading can't inject markup or
// scripts into the page. Styling lives in the `.lms-prose` block in globals.css.
export function ReadingBody({ markdown }: { markdown: string }) {
  return (
    <div className="lms-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // Links in a reading go elsewhere; keep the member's place in the course.
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
