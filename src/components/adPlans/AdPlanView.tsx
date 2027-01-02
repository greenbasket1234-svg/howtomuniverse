import { Fragment, useMemo } from 'react';
import { parsePlan, type PlanInline } from '../../utils/planMarkdown';

function Inline({ parts }: { parts: PlanInline[] }) {
  return <>{parts.map((part, i) => {
    const text = part.href ? <a href={part.href} target="_blank" rel="noopener noreferrer">{part.text}</a> : part.text;
    return part.bold ? <strong key={i}>{text}</strong> : <Fragment key={i}>{text}</Fragment>;
  })}</>;
}
const Lines = ({ lines }: { lines: PlanInline[][] }) => <>{lines.map((line, i) => <Fragment key={i}>{i > 0 && <br/>}<Inline parts={line}/></Fragment>)}</>;

/** 기획안 본문(보기 전용). 직원 미리보기와 광고주 화면이 같은 모양을 씁니다. */
export function AdPlanView({ content }: { content: string }) {
  const blocks = useMemo(() => parsePlan(content), [content]);
  if (!blocks.length) return <p className="adp-empty">아직 내용이 없어요.</p>;
  return (
    <div className="adp-doc" data-no-universal-filter data-no-mobile-cards>
      {blocks.map((block, i) => {
        if (block.type === 'heading') {
          const Tag = (['h3', 'h4', 'h5'] as const)[block.level - 1];
          return <Tag key={i}><Inline parts={block.text}/></Tag>;
        }
        if (block.type === 'paragraph') return <p key={i}><Lines lines={block.lines}/></p>;
        if (block.type === 'quote') return <blockquote key={i}><Lines lines={block.lines}/></blockquote>;
        if (block.type === 'rule') return <hr key={i}/>;
        if (block.type === 'list') {
          const List = block.ordered ? 'ol' : 'ul';
          return (
            <List key={i}>
              {block.items.map((item, n) => (
                <li key={n} className={item.checked === undefined ? undefined : 'task'} style={item.depth ? { marginLeft: item.depth * 18 } : undefined}>
                  {item.checked !== undefined && <input type="checkbox" checked={item.checked} disabled aria-label={item.checked ? '끝난 일' : '할 일'}/>}
                  <span><Inline parts={item.text}/></span>
                </li>
              ))}
            </List>
          );
        }
        return (
          <div key={i} className="adp-table" tabIndex={0} role="region" aria-label="기획안 표">
            <table>
              <thead><tr>{block.head.map((cell, c) => <th key={c} scope="col" className={block.numeric[c] ? 'num' : undefined}><Inline parts={cell}/></th>)}</tr></thead>
              <tbody>{block.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c} className={block.numeric[c] ? 'num' : undefined}><Inline parts={cell}/></td>)}</tr>)}</tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
