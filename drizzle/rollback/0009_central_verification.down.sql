DROP TABLE IF EXISTS guardian_consents, verification_events, verification_feature_rules, verification_profiles, verification_role_requirements;
DROP TYPE IF EXISTS access_status; DROP TYPE IF EXISTS verify_role;
ALTER TABLE verification_requests DROP COLUMN IF EXISTS document_number_hash, DROP COLUMN IF EXISTS liveness_status, DROP COLUMN IF EXISTS liveness_method, DROP COLUMN IF EXISTS liveness_evidence, DROP COLUMN IF EXISTS face_match_status, DROP COLUMN IF EXISTS face_match_score, DROP COLUMN IF EXISTS consent_version, DROP COLUMN IF EXISTS consent_at;
