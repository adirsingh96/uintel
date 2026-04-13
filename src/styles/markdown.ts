/**
 * Shared CSS for ReactMarkdown output. Apply via:
 *   <style>{MARKDOWN_CSS}</style>
 *   <div className="ai-bubble">...</div>
 */
export const MARKDOWN_CSS = `
  .ai-bubble p { margin: 0 0 8px; }
  .ai-bubble p:last-child { margin-bottom: 0; }
  .ai-bubble h1, .ai-bubble h2, .ai-bubble h3 {
    color: #e2e8f0; font-weight: 700; margin: 10px 0 4px;
  }
  .ai-bubble h1 { font-size: 15px; }
  .ai-bubble h2 { font-size: 14px; }
  .ai-bubble h3 { font-size: 13px; }
  .ai-bubble strong { color: #c7d2fe; font-weight: 600; }
  .ai-bubble em { color: #a5b4fc; }
  .ai-bubble ul, .ai-bubble ol { margin: 4px 0 8px 16px; padding: 0; }
  .ai-bubble li { margin-bottom: 2px; }
  .ai-bubble code {
    background: #2d2d3f; color: #a5b4fc;
    padding: 1px 5px; border-radius: 4px; font-size: 12px;
  }
  .ai-bubble pre {
    background: #2d2d3f; border-radius: 8px;
    padding: 10px 12px; margin: 6px 0; overflow-x: auto;
  }
  .ai-bubble pre code { background: none; padding: 0; color: #e2e8f0; }
  .ai-bubble a { color: #818cf8; text-decoration: underline; }
  .ai-bubble hr { border: none; border-top: 1px solid #2d2d3f; margin: 8px 0; }
  .ai-bubble blockquote {
    border-left: 3px solid #4f46e5; margin: 4px 0;
    padding-left: 10px; color: #9ca3af;
  }
`;
