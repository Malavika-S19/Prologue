USE prologue_db;

ALTER TABLE role_change_logs
    DROP FOREIGN KEY fk_role_log_user,
    DROP FOREIGN KEY fk_role_log_admin;

ALTER TABLE role_change_logs
    MODIFY COLUMN user_id BIGINT UNSIGNED NULL,
    MODIFY COLUMN changed_by BIGINT UNSIGNED NULL;

ALTER TABLE role_change_logs
    ADD CONSTRAINT fk_role_log_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE SET NULL
        ON UPDATE RESTRICT,
    ADD CONSTRAINT fk_role_log_admin
        FOREIGN KEY (changed_by)
        REFERENCES users(id)
        ON DELETE SET NULL
        ON UPDATE RESTRICT;
