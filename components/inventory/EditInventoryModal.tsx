"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { useDurableMutation } from "@/components/recovery/DurableMutationProvider";
import type { InventoryItemRow } from "./InventoryClient";

export default function EditInventoryModal({item,onClose,onSaved,currency}:{item:InventoryItemRow;onClose:()=>void;onSaved:()=>void;currency:string}) {
  const [name,setName]=useState(item.name), [category,setCategory]=useState(item.category), [supplier,setSupplier]=useState(item.supplier ?? "");
  const [reorder,setReorder]=useState(String(item.reorderLevel)), [cost,setCost]=useState(String(item.costPerUnit));
  const [error,setError]=useState<string|null>(null), [loading,setLoading]=useState(false);
  const {submit}=useDurableMutation();
  async function save(e:React.FormEvent) {
    e.preventDefault(); if(loading) return; setLoading(true); setError(null);
    try {
      const expected={name:item.name,category:item.category,supplier:item.supplier,reorderLevel:item.reorderLevel,costPerUnit:item.costPerUnit};
      const data={name,category,supplier:supplier || null,reorderLevel:reorder,costPerUnit:cost};
      const response=await submit("INVENTORY_METADATA",`/api/inventory/${item.id}`,"PATCH",{expected,data});
      if(!response.ok) {const result=await response.json().catch(()=>null); throw new Error(result?.error || "Inventory edit was not confirmed.");}
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not confirm the edit. Use the recovery panel before retrying."); }
    finally {setLoading(false);}
  }
  return <div className="fixed inset-0 z-20 flex items-center justify-center bg-navy/45 backdrop-blur-[2px] p-4"><div role="dialog" aria-modal="true" className="card w-full max-w-md max-h-[90vh] overflow-y-auto">
    <div className="flex justify-between mb-4"><h2>Edit inventory item</h2><button type="button" aria-label="Close edit" onClick={onClose}><X size={18}/></button></div>
    <p className="text-xs text-text-secondary mb-3">Changing these details does not adjust stock. Unit cost is shown in {currency} (current hotel setting).</p>
    {error && <p role="alert" className="text-sm text-danger mb-3">{error}</p>}
    <form onSubmit={save} className="space-y-3">
      <label className="block text-sm">Name<input className="w-full rounded-control border border-border px-3 py-2" required maxLength={200} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label className="block text-sm">Category<input className="w-full rounded-control border border-border px-3 py-2" required maxLength={200} value={category} onChange={e=>setCategory(e.target.value)}/></label>
      <label className="block text-sm">Supplier<input className="w-full rounded-control border border-border px-3 py-2" maxLength={200} value={supplier} onChange={e=>setSupplier(e.target.value)}/></label>
      <label className="block text-sm">Reorder level ({item.unit})<input className="w-full rounded-control border border-border px-3 py-2" type="number" min="0" step="0.01" required value={reorder} onChange={e=>setReorder(e.target.value)}/></label>
      <label className="block text-sm">Cost per {item.unit}<input className="w-full rounded-control border border-border px-3 py-2" type="number" min="0" step="0.0001" required value={cost} onChange={e=>setCost(e.target.value)}/></label>
      <div className="flex gap-2"><button type="button" onClick={onClose} className="btn-secondary flex-1">Cancel</button><button type="submit" disabled={loading} className="btn-primary flex-1">{loading ? "Saving..." : "Save details"}</button></div>
    </form>
  </div></div>;
}
