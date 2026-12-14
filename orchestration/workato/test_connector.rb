# Minimal stand-in for the Workato SDK runtime: get/post/headers/parse_json with lazy requests.
# It runs the connector's real lambdas against the real service on a local port.
# The official runner (workato-connector-sdk gem) was not reachable from the build machine: see README.
require 'json'
require 'net/http'
require 'uri'
require 'minitest/autorun'

class Runtime
  class Request
    def initialize(rt, method, path) = (@rt, @method, @path, @payload, @params = rt, method, path, nil, {})
    def payload(h) = (@payload = h; self)
    def params(h) = (@params = h.compact; self)
    def result = (@result ||= @rt.execute(@method, @path, @payload, @params))
    def method_missing(name, *args, &blk) = result.public_send(name, *args, &blk)
    def respond_to_missing?(*) = true
  end

  attr_reader :connector
  def initialize(file, connection)
    @connection = connection
    @connector = instance_eval(File.read(file), file)
  end
  def headers(h) = (@headers = h)
  def get(path) = Request.new(self, :get, path)
  def post(path) = Request.new(self, :post, path)
  def parse_json(s) = JSON.parse(s)
  def resolve(v) = v.is_a?(Request) ? v.result : v

  def execute(method, path, payload, params)
    @connector[:connection][:authorization][:apply].call(@connection)
    uri = URI(@connector[:connection][:base_uri].call(@connection) + path)
    uri.query = URI.encode_www_form(params) unless params.empty?
    req = method == :get ? Net::HTTP::Get.new(uri) : Net::HTTP::Post.new(uri)
    @headers.each { |k, v| req[k] = v }
    if payload
      req['Content-Type'] = 'application/json'
      req.body = JSON.generate(payload)
    end
    res = Net::HTTP.start(uri.host, uri.port) { |h| h.request(req) }
    raise "#{res.code}: #{res.body}" unless res.code.start_with?('2')
    JSON.parse(res.body)
  end
end

ROOT = File.expand_path('../..', __dir__)
PORT = 18_000 + rand(1000)
SERVER = spawn({ 'PORT' => PORT.to_s, 'SHOWCASE' => 'samples', 'ORCH_TOKEN' => 'wk-token' }, 'node', File.join(ROOT, 'src/server.js'), out: File::NULL, err: File::NULL)
Minitest.after_run { Process.kill('TERM', SERVER) }
30.times { break if (Net::HTTP.get_response(URI("http://127.0.0.1:#{PORT}/healthz")) rescue nil); sleep 0.2 }

CASES = JSON.parse(File.read(File.join(ROOT, 'fixtures/calls.json')))['cases']

class ConnectorTest < Minitest::Test
  def rt(token = 'wk-token') = Runtime.new(File.join(__dir__, 'connector.rb'), { 'base_url' => "http://127.0.0.1:#{PORT}", 'api_token' => token })

  def test_connection_test_passes_and_bad_token_fails
    r = rt
    r.resolve(r.connector[:test].call({})).to_a
    bad = rt('nope')
    assert_raises(RuntimeError) { bad.resolve(bad.connector[:test].call({})).to_a }
  end

  def test_qualify_apply_then_poll
    r = rt
    c = CASES.find { |x| x['id'] == 'c16' }
    q = r.connector[:actions][:qualify_call][:execute].call({}, { 'tenant_id' => 'andes-cowork', 'call' => JSON.generate(c['call']), 'transcript' => JSON.generate(c['transcript']) })
    assert_equal 'upsert_lead', q['action']
    assert_equal 'sql', q['stage']
    assert_equal 'sample', q['model_status']
    a = r.resolve(r.connector[:actions][:apply_crm_command][:execute].call({}, { 'command' => q['command'] }))
    assert_equal 'monday', a['crm']
    poll = r.connector[:triggers][:new_processed_call][:poll].call({}, {}, nil)
    ids = poll[:events].map { |e| r.connector[:triggers][:new_processed_call][:dedup].call(e) }
    assert_includes ids, c['call']['id'].to_s
    again = r.connector[:triggers][:new_processed_call][:poll].call({}, {}, poll[:next_poll])
    assert_empty again[:events].to_a
  end

  def test_pick_lists_and_schemas
    r = rt
    assert_equal 3, r.connector[:pick_lists][:tenants].call({}).size
    fields = r.connector[:object_definitions][:command][:fields].call({}, {})
    assert_equal %w[tenant_id call_id phone action stage note contact follow_up], fields.map { |f| f[:name] }
  end
end
