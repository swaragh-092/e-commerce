'use strict';

module.exports = {
  async up(queryInterface) {
    const db = queryInterface.sequelize;
    await db.transaction(async transaction => {
      await db.query(`
        CREATE TABLE support_tickets (
          id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) ON DELETE CASCADE,
          email text NOT NULL, order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
          topic text NOT NULL, status text NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'waiting', 'resolved')),
          assignee_id uuid REFERENCES users(id) ON DELETE SET NULL,
          created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
          revision integer NOT NULL DEFAULT 0, first_reply_at timestamptz, reopen_count integer NOT NULL DEFAULT 0
        );
        CREATE INDEX support_queue_status ON support_tickets(status, updated_at DESC, id DESC);
        CREATE INDEX support_queue_assignee ON support_tickets(assignee_id, updated_at DESC, id DESC);
        CREATE INDEX support_customer ON support_tickets(user_id, updated_at DESC, id DESC);
        CREATE TABLE support_messages (
          ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
          id uuid NOT NULL, actor text NOT NULL CHECK (actor IN ('customer', 'staff')),
          body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY(ticket_id, id)
        );
        CREATE INDEX support_thread ON support_messages(ticket_id, created_at DESC, id DESC);
        CREATE TABLE support_access (
          token_hash text PRIMARY KEY, ticket_id uuid NOT NULL,
          purpose text NOT NULL CHECK (purpose IN ('draft', 'link', 'session')),
          draft jsonb, expires_at timestamptz NOT NULL
        );
        CREATE INDEX support_access_expiration ON support_access(expires_at);
        INSERT INTO permissions(id,key,name,permission_group,description,created_at,updated_at)
          VALUES (gen_random_uuid(),'support.read','Read support','support','Read customer support tickets',now(),now()),
                 (gen_random_uuid(),'support.manage','Manage support','support','Reply to and manage support tickets',now(),now())
          ON CONFLICT (key) DO NOTHING;
        INSERT INTO role_permissions(id,role_id,permission_id,created_at,updated_at)
          SELECT gen_random_uuid(),r.id,p.id,now(),now()
          FROM roles r CROSS JOIN permissions p
          WHERE r.slug='super_admin' AND p.key IN ('support.read','support.manage')
          AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id=r.id AND rp.permission_id=p.id);
      `, { transaction });
      for (const [name, subject] of [
        ['support_verify', 'Confirm your support request'], ['support_access', 'Open your support request'],
        ['support_received', 'Your support request was received'], ['support_reply', 'You have a support reply'],
      ]) {
        await db.query(`INSERT INTO notification_templates
          (id,name,channel,subject,body_html,body_text,is_active,created_at,updated_at)
          VALUES(gen_random_uuid(),:name,'email',:subject,:html,:body,true,now(),now())
          ON CONFLICT (name,channel) DO NOTHING`, {
          transaction, replacements: { name, subject, html: '<p><a href="{{thread_url}}">Open support request</a></p>', body: '{{thread_url}}' },
        });
      }
    });
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE support_access, support_messages, support_tickets');
  },
};
