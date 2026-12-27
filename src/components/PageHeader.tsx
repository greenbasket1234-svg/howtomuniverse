import { Description } from '../control/CompanyUi';

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-header">
      <div className="page-header-top">
        <div>
          <h1>{title}</h1>
          {description && <Description text={description}/>}
        </div>
        {action}
      </div>
    </div>
  );
}
