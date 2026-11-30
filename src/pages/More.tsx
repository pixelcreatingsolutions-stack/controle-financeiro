import { Link } from 'react-router-dom';
import { MORE_LINKS } from '../components/Layout';
import { Card, PageHeader, RightIcon } from '../components/ui';

export default function More() {
  return (
    <>
      <PageHeader title="Mais" />
      <Card className="divide-y divide-slate-100">
        {MORE_LINKS.map(({ to, label, Icon }) => (
          <Link key={to} to={to} className="flex items-center gap-3 px-4 py-3.5 text-slate-700 hover:bg-slate-50">
            <Icon />
            <span className="flex-1 font-medium">{label}</span>
            <span className="text-slate-400">
              <RightIcon />
            </span>
          </Link>
        ))}
      </Card>
    </>
  );
}
