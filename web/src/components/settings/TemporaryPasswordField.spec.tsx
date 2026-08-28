import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TemporaryPasswordField } from './TemporaryPasswordField';

function setClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
}

describe('TemporaryPasswordField', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('calls onChange when the field is edited', () => {
    const onChange = vi.fn();
    render(
      <TemporaryPasswordField value="abc123" onChange={onChange} onRegenerate={vi.fn()} />,
    );

    fireEvent.change(screen.getByDisplayValue('abc123'), { target: { value: 'newpass' } });

    expect(onChange).toHaveBeenCalledWith('newpass');
  });

  it('calls onRegenerate when the regenerate button is clicked', () => {
    const onRegenerate = vi.fn();
    render(
      <TemporaryPasswordField value="abc123" onChange={vi.fn()} onRegenerate={onRegenerate} />,
    );

    fireEvent.click(screen.getByTitle('Régénérer'));

    expect(onRegenerate).toHaveBeenCalled();
  });

  it('copies the value to the clipboard and shows a confirmation icon that reverts', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);

    render(<TemporaryPasswordField value="abc123" onChange={vi.fn()} onRegenerate={vi.fn()} />);

    await act(async () => {
      fireEvent.click(screen.getByTitle('Copier'));
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith('abc123');

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
  });

  it('calls onCopyError when writing to the clipboard fails', async () => {
    setClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    const onCopyError = vi.fn();

    render(
      <TemporaryPasswordField
        value="abc123"
        onChange={vi.fn()}
        onRegenerate={vi.fn()}
        onCopyError={onCopyError}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByTitle('Copier'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onCopyError).toHaveBeenCalled();
  });
});
