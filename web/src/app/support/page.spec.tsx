import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import SupportPage from './page';

describe('SupportPage', () => {
  it('renders the contact details and a link back to login', () => {
    render(<SupportPage />);

    expect(screen.getByRole('heading', { name: 'Support' })).toBeInTheDocument();
    expect(screen.getByText('support@siteticket.app')).toBeInTheDocument();
    expect(screen.getByText('+212 6 34 55 78 29')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Retour à la connexion/ })).toHaveAttribute('href', '/login');
  });
});
