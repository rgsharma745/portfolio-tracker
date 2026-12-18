import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('app-dark');
  });

  function create(): ThemeService {
    const service = TestBed.inject(ThemeService);
    TestBed.tick();
    return service;
  }

  it('defaults to system mode', () => {
    expect(create().mode()).toBe('system');
  });

  it('adds .app-dark to <html> in dark mode and persists the choice', () => {
    const service = create();
    service.setMode('dark');
    TestBed.tick();
    expect(document.documentElement.classList.contains('app-dark')).toBe(true);
    expect(localStorage.getItem('pt.theme')).toBe('dark');
  });

  it('toggle flips between light and dark', () => {
    const service = create();
    service.setMode('light');
    service.toggle();
    TestBed.tick();
    expect(service.mode()).toBe('dark');
    expect(document.documentElement.classList.contains('app-dark')).toBe(true);
  });

  it('defaults to emerald and rejects unsupported saved colours', () => {
    localStorage.setItem('pt.accent', 'unknown');
    expect(create().accent()).toBe('emerald');
  });

  it('restores the accent and keeps it independent of the light and dark modes', () => {
    localStorage.setItem('pt.accent', 'blue');
    const service = create();
    expect(service.accent()).toBe('blue');
    service.setAccent('violet');
    service.setMode('dark');
    TestBed.tick();
    expect(service.accent()).toBe('violet');
    expect(localStorage.getItem('pt.accent')).toBe('violet');
    expect(document.documentElement.style.getPropertyValue('--p-primary-800')).toBe(
      'var(--p-violet-800)',
    );
    service.setAccent('emerald');
    TestBed.tick();
    expect(service.mode()).toBe('dark');
  });

  it('restores a stored mode', () => {
    localStorage.setItem('pt.theme', 'light');
    expect(create().mode()).toBe('light');
  });
});
