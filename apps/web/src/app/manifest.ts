import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'VyaparSetu',
    short_name: 'VyaparSetu',
    description: 'Neighbourhood Commerce Operating System for India',
    start_url: '/',
    display: 'standalone',
    background_color: '#fafaf7',
    theme_color: '#0f766e',
  };
}
