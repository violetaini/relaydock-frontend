import {render,cleanup,fireEvent,screen} from '@testing-library/react';
import {afterEach,it,expect,vi} from 'vitest';
import {LoginScreen} from './auth-screens';
import {BrandingProvider,DEFAULT_BRANDING,normalizeBranding} from './brand';
import {api} from './api';
afterEach(()=>{cleanup();vi.restoreAllMocks()});
it('inherits the Bing source only when no instance list was supplied',()=>{
 expect(normalizeBranding({name:'Demo'}).login_background_urls).toEqual(['https://api.timelessq.com/bing/random']);
 expect(normalizeBranding({name:'Demo',login_background_urls:['https://images.example/custom']}).login_background_urls).toEqual(['https://images.example/custom']);
 expect(normalizeBranding({name:'Demo',login_background_urls:[]}).login_background_urls).toEqual([]);
});
it('uses the official glass layout by default',async()=>{
 vi.spyOn(api,'get').mockResolvedValue({providers:[],enabled:false});
 const {container}=render(<LoginScreen onLogin={()=>{}} />);
 await screen.findByLabelText('账号');
 expect(container.querySelector('main')).toHaveClass('glass-login');
});
it('selects a random background once and falls back on image failure',async()=>{
 vi.spyOn(api,'get').mockResolvedValue({providers:[],enabled:false});
 const branding={...DEFAULT_BRANDING,login_background_mode:'random',login_background_urls:['https://images.example/one.jpg','https://images.example/two.jpg']};
 const view=render(<BrandingProvider branding={branding}><LoginScreen onLogin={()=>{}} /></BrandingProvider>);
 await screen.findByLabelText('账号');
 const image=view.container.querySelector('.login-background-image')!;
 const source=image.getAttribute('src');expect(source).toMatch(/^https:\/\/images.example\/(one|two)\.jpg\?_bg=\d+-\d+$/);
 fireEvent.change(view.container.querySelector('input[autocomplete=username]')!,{target:{value:'example'}});
 expect(image.getAttribute('src')).toBe(source);
 fireEvent.error(image);expect(view.container.querySelector('.login-background-image')).toBeNull();
 expect(view.container.querySelector('main')).not.toHaveClass('has-login-background');
});
it('renders a muted looping video background in video mode and for video URLs',async()=>{
 vi.spyOn(api,'get').mockResolvedValue({providers:[],enabled:false});
 const branding={...DEFAULT_BRANDING,login_background_mode:'video'};
 const view=render(<BrandingProvider branding={branding}><LoginScreen onLogin={()=>{}} wallpaper="https://cdn.example.com/bg.mp4" /></BrandingProvider>);
 await screen.findByLabelText('账号');
 const video=view.container.querySelector('video.login-background-image') as HTMLVideoElement|null;
 expect(video).not.toBeNull();
 expect(video?.getAttribute('src')).toBe('https://cdn.example.com/bg.mp4');
 expect(video?.muted).toBe(true);
 expect(video?.loop).toBe(true);
 fireEvent.error(video!);
 expect(view.container.querySelector('.login-background-image')).toBeNull();
 view.rerender(<BrandingProvider branding={{...DEFAULT_BRANDING,login_background_mode:'fixed'}}><LoginScreen onLogin={()=>{}} wallpaper="/api/public/background-video/bg_123456.mp4" /></BrandingProvider>);
 expect(view.container.querySelector('video.login-background-image')?.getAttribute('src')).toBe('/api/public/background-video/bg_123456.mp4');
});
