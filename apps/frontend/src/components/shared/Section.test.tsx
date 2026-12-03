import { render, screen } from '@testing-library/react';
import { Users } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import { Section } from './Section';

describe('Section', () => {
  it('renders title, description, action and content', () => {
    render(
      <Section title="Comptes" description="Qui peut se connecter" action={<button>Ajouter</button>}>
        <p>Contenu</p>
      </Section>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Comptes' })).toBeInTheDocument();
    expect(screen.getByText('Qui peut se connecter')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajouter' })).toBeInTheDocument();
    expect(screen.getByText('Contenu')).toBeInTheDocument();
  });

  it('shows the icon in a neutral chip', () => {
    const { container } = render(<Section title="Notes" icon={Users} />);
    expect(container.querySelector('svg')?.parentElement).toHaveClass('bg-muted', 'text-muted-foreground');
  });

  it('has a compact size with a smaller title and padding', () => {
    render(
      <Section title="Chiffres clés" size="compact">
        <div data-testid="body" />
      </Section>,
    );
    expect(screen.getByRole('heading', { name: 'Chiffres clés' })).toHaveClass('text-lg');
    expect(screen.getByTestId('body').parentElement).toHaveClass('px-4');
  });

  it('drops the body padding when flush', () => {
    render(
      <Section title="Tableau" flush>
        <div data-testid="body" />
      </Section>,
    );
    expect(screen.getByTestId('body').parentElement).not.toHaveClass('px-5');
  });
});
