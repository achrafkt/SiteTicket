import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { WeatherWidget } from './WeatherWidget';

function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    json: () => Promise.resolve(body),
  };
}

const openMeteoPayload = {
  current: { temperature_2m: 21.4, weather_code: 3, wind_speed_10m: 12.2 },
  daily: {
    time: ['2026-08-27', '2026-08-28', '2026-08-29', '2026-08-30'],
    weather_code: [3, 61, 999, 0],
    temperature_2m_max: [25.6, 22.1, 20.9, 24.4],
    temperature_2m_min: [15.2, 14.8, 13.1, 16.0],
  },
};

describe('WeatherWidget', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders nothing when coordinates are missing', () => {
    const { container } = render(<WeatherWidget lat={null} lng={null} />);
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches the forecast and renders the current + daily conditions, including an unmapped code', async () => {
    fetchMock.mockResolvedValue(jsonResponse(openMeteoPayload));

    render(<WeatherWidget lat={31.63} lng={-7.99} />);

    expect(screen.getByText('Chargement de la météo...')).toBeInTheDocument();

    await waitFor(() => expect(screen.getByText('21°C')).toBeInTheDocument());

    expect(screen.getByText('Couvert')).toBeInTheDocument();
    expect(screen.getByText(/12 km\/h/)).toBeInTheDocument();
    // 3 daily columns rendered, including one whose code (999) has no
    // mapping and falls back to the "unknown conditions" icon.
    expect(screen.getByText('22°')).toBeInTheDocument();
    expect(screen.getByText('21°')).toBeInTheDocument();
    expect(screen.getByText('24°')).toBeInTheDocument();

    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('latitude=31.63');
    expect(String(url)).toContain('longitude=-7.99');
  });

  it('renders nothing when the response is not ok', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, false));

    const { container } = render(<WeatherWidget lat={1} lng={2} />);

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('renders nothing when the fetch rejects', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));

    const { container } = render(<WeatherWidget lat={1} lng={2} />);

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('does not update state after unmount', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    let resolveFetch: (value: unknown) => void = () => {};
    fetchMock.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );

    const { unmount } = render(<WeatherWidget lat={1} lng={2} />);
    unmount();

    await act(async () => {
      resolveFetch(jsonResponse(openMeteoPayload));
      await Promise.resolve();
      await Promise.resolve();
    });

    // The cancelled-cleanup guard in the effect must prevent a setState call
    // after unmount, which React would otherwise report via console.error.
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
