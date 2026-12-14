# Workato custom connector (Connector SDK). Same API as n8n and Zapier.
# Recipe: Aircall trigger (or this connector's poll trigger) -> Qualify call -> IF action -> Apply CRM command.
{
  title: 'Inbound Call Qualifier',

  connection: {
    fields: [
      { name: 'base_url', label: 'Service URL', optional: false, hint: 'e.g. https://qualifier.example.com' },
      { name: 'api_token', label: 'API token', optional: false, control_type: 'password' }
    ],
    authorization: {
      type: 'custom_auth',
      apply: lambda do |connection|
        headers('Authorization' => "Bearer #{connection['api_token']}")
      end
    },
    base_uri: lambda do |connection|
      connection['base_url']
    end
  },

  test: lambda do |_connection|
    get('/v1/results')
  end,

  object_definitions: {
    command: {
      fields: lambda do |_connection, _config_fields|
        [
          { name: 'tenant_id' }, { name: 'call_id', type: 'integer' }, { name: 'phone' },
          { name: 'action', control_type: 'select', pick_list: 'actions' },
          { name: 'stage' }, { name: 'note' },
          { name: 'contact', type: 'object', properties: [{ name: 'first_name' }, { name: 'last_name' }, { name: 'company' }, { name: 'city' }] },
          { name: 'follow_up', type: 'object', properties: [{ name: 'channel' }, { name: 'due_in_hours', type: 'integer' }, { name: 'owner_queue' }, { name: 'template_id' }] }
        ]
      end
    },
    result: {
      fields: lambda do |_connection, _config_fields|
        [
          { name: 'call_id', type: 'integer' }, { name: 'applied', type: 'boolean' }, { name: 'crm' },
          { name: 'record_id' }, { name: 'created', type: 'boolean' }, { name: 'stage' }, { name: 'task_id' },
          { name: 'action' }, { name: 'at', type: 'date_time' }
        ]
      end
    }
  },

  actions: {
    qualify_call: {
      title: 'Qualify call',
      subtitle: 'Guards, Claude step and business rules. Writes nothing.',
      input_fields: lambda do |_object_definitions|
        [
          { name: 'tenant_id', control_type: 'select', pick_list: 'tenants', optional: false },
          { name: 'call', label: 'Call (JSON)', control_type: 'text-area', optional: false },
          { name: 'transcript', label: 'Transcript (JSON)', control_type: 'text-area', optional: false }
        ]
      end,
      execute: lambda do |_connection, input|
        response = post('/v1/qualify').payload(
          tenant_id: input['tenant_id'],
          call: parse_json(input['call']),
          transcript: parse_json(input['transcript'])
        )
        response.merge('action' => response.dig('command', 'action'), 'stage' => response.dig('command', 'stage'))
      end,
      output_fields: lambda do |object_definitions|
        [
          { name: 'model_status' }, { name: 'needs_human', type: 'boolean' }, { name: 'action' }, { name: 'stage' },
          { name: 'fired', type: 'array', of: 'string' }, { name: 'flags', type: 'array', of: 'string' },
          { name: 'command', type: 'object', properties: object_definitions['command'] }
        ]
      end
    },

    apply_crm_command: {
      title: 'Apply CRM command',
      subtitle: 'HubSpot, Salesforce or monday.com, chosen by the tenant',
      input_fields: lambda do |object_definitions|
        [{ name: 'command', type: 'object', properties: object_definitions['command'], optional: false }]
      end,
      execute: lambda do |_connection, input|
        post('/v1/crm/apply').payload(command: input['command'])
      end,
      output_fields: lambda do |object_definitions|
        object_definitions['result']
      end
    }
  },

  triggers: {
    new_processed_call: {
      title: 'New processed call',
      poll: lambda do |_connection, _input, closure|
        since = closure
        results = get('/v1/results').params(since: since)
        {
          events: results,
          next_poll: results.last ? results.last['at'] : since,
          can_poll_more: false
        }
      end,
      dedup: lambda do |result|
        result['call_id'].to_s
      end,
      output_fields: lambda do |object_definitions|
        object_definitions['result']
      end
    }
  },

  pick_lists: {
    tenants: lambda do |_connection|
      [['Nubia Solar (HubSpot)', 'nubia-solar'], ['Rota Fretes (Salesforce)', 'rota-fretes'], ['Andes Cowork (monday.com)', 'andes-cowork']]
    end,
    actions: lambda do |_connection|
      %w[upsert_lead log_support_call review_queue discard].map { |a| [a, a] }
    end
  }
}
