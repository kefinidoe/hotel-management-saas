// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import InventoryClient from '@/components/inventory/InventoryClient';
vi.mock('@/components/recovery/DurableMutationProvider',()=>({useDurableMutation:()=>({submit:vi.fn()})}));
const kpis={totalItems:0,totalValue:0,lowStock:0,outOfStock:0,todaysConsumption:0,todaysPurchases:0};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('manual stock alert recovery',()=>{
  it('shows failed refresh without repeating stock actions, then retries with bound context',async()=>{
    const fetchMock=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({error:'unavailable'}),{status:503})).mockResolvedValueOnce(new Response(JSON.stringify({ok:true,created:1}),{status:200}));
    vi.stubGlobal('fetch',fetchMock);
    render(<InventoryClient hotelId="h" actorId="actor" initialItems={[]} kpis={kpis}/>);
    fireEvent.click(screen.getByRole('button',{name:'Check stock alerts'}));
    expect(await screen.findByText(/Alert refresh was not confirmed/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Check stock alerts'}));
    expect(await screen.findByText(/1 new notification/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/inventory/alerts/sync');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({method:'POST',headers:{'x-expected-hotel-id':'h','x-expected-actor-id':'actor'}});
  });
  it('does not report success on malformed payloads or permit overlapping checks',async()=>{
    let resolve!: (value:Response)=>void;
    const fetchMock=vi.fn().mockReturnValue(new Promise<Response>(r=>{resolve=r;})); vi.stubGlobal('fetch',fetchMock);
    render(<InventoryClient hotelId="h" actorId="actor" initialItems={[]} kpis={kpis}/>);
    fireEvent.click(screen.getByRole('button',{name:'Check stock alerts'}));
    const button=screen.getByRole('button',{name:'Checking stock alerts...'}); expect((button as HTMLButtonElement).disabled).toBe(true); fireEvent.click(button);
    expect(fetchMock).toHaveBeenCalledTimes(1); resolve(new Response('{"ok":true,"created":"1"}',{status:200}));
    await waitFor(()=>expect(screen.getByText(/Alert refresh was not confirmed/)).toBeTruthy());
  });
});
