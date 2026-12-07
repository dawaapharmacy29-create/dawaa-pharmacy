-- Staff-session clients use the anon transport role plus a verified x-dawaa-session-token.
-- All three SECURITY DEFINER RPCs call purchase_review_actor_v1 before returning data or writing.
-- That guard resolves the verified, unexpired, unrevoked staff session (or authenticated user)
-- and requires active management privileges. No table privileges are granted.
grant execute on function public.list_inventory_purchase_categories_v1() to anon;
grant execute on function public.set_inventory_purchase_category_v1(text,text) to anon;
grant execute on function public.dawaa_inventory_orders_full_v1(text,numeric,integer,date) to anon;
notify pgrst, 'reload schema';
