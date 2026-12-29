-- Disposable fixture only. One statement for the data and the advisory pause.
CREATE FUNCTION public.ranking_v1_api_read(p_league_id uuid,p_actor_id uuid,p_view text,
 p_id text,p_deadline timestamptz,p_unsubmitted_only boolean) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $f$
DECLARE status jsonb; content jsonb;
BEGIN
  status:=public.ranking_v1_api_write_status(p_league_id,p_actor_id);
  IF p_view='accepting' THEN
    content:=public.ranking_v1_api_accepting(p_league_id,p_actor_id,p_id,p_deadline,p_unsubmitted_only);
  ELSIF p_deadline IS NULL AND p_unsubmitted_only IS FALSE THEN
    CASE
      WHEN p_view='list' AND p_id IS NULL THEN
        content:=public.ranking_v1_api_list(p_league_id,p_actor_id);
      WHEN p_view='more' THEN
        content:=public.ranking_v1_api_more(p_league_id,p_actor_id,p_id);
      WHEN p_view='snapshot' AND p_id IS NOT NULL THEN
        content:=public.ranking_v1_api_snapshot(p_league_id,p_id,p_actor_id);
        -- Membership-only restore fixtures also run before the comparison layer.
        IF to_regprocedure('public.ranking_v1_api_pick_revision(uuid,text,uuid)') IS NOT NULL THEN
          content:=content || jsonb_build_object('pickRevision',
            public.ranking_v1_api_pick_revision(p_league_id,p_id,p_actor_id));
        END IF;
      ELSE RAISE EXCEPTION 'invalid ranking read' USING ERRCODE='22023';
    END CASE;
  ELSE RAISE EXCEPTION 'invalid ranking read' USING ERRCODE='22023';
  END IF;
  RETURN content || jsonb_build_object('paused',status->'paused');
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_read(uuid,uuid,text,text,timestamptz,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_read(uuid,uuid,text,text,timestamptz,boolean) TO authenticated;
