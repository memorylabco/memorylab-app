// Runs a script on Hermes as React Native's bridgeless runtime hosts it: with timers and queueMicrotask as host
// functions, and the microtask queue drained after each task. Its crypto stands in for the one the app installs from
// expo-crypto, which is native.
#include <hermes/hermes.h>
#include <jsi/jsi.h>

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <map>
#include <memory>
#include <sstream>

using namespace facebook;

namespace {

struct Timer {
  std::shared_ptr<jsi::Function> callback;
  double interval;  // Negative for a timeout.
};

// Timers fire in order of when they are due, without waiting in real time.
struct Timers {
  double now = 0;
  int nextId = 1;
  std::multimap<std::pair<double, int>, int> due;
  std::map<int, Timer> timers;

  int add(jsi::Runtime &rt, const jsi::Value *args, size_t count, bool repeat) {
    double delay = count > 1 && args[1].isNumber() ? std::max(0.0, args[1].getNumber()) : 0;
    int id = nextId++;
    timers[id] = {std::make_shared<jsi::Function>(args[0].asObject(rt).asFunction(rt)), repeat ? delay : -1};
    due.insert({{now + delay, id}, id});
    return id;
  }

  // Runs the next timer due, and says whether there was one.
  bool runNext(jsi::Runtime &rt) {
    while (!due.empty()) {
      auto first = due.begin();
      auto [when, id] = first->first;
      due.erase(first);
      auto found = timers.find(id);
      if (found == timers.end()) continue;
      now = when;
      auto timer = found->second;
      if (timer.interval < 0) timers.erase(found);
      else due.insert({{now + timer.interval, id}, id});
      timer.callback->call(rt);
      return true;
    }
    return false;
  }
};

jsi::Function hostFunction(jsi::Runtime &rt, const char *name, jsi::HostFunctionType body) {
  return jsi::Function::createFromHostFunction(rt, jsi::PropNameID::forAscii(rt, name), 1, std::move(body));
}

}  // namespace

int main(int argc, char **argv) {
  if (argc < 2) {
    std::cerr << "usage: hermes-host <script.js>" << std::endl;
    return 2;
  }
  std::ifstream file(argv[1], std::ios::binary);
  std::stringstream source;
  source << file.rdbuf();

  auto config = ::hermes::vm::RuntimeConfig::Builder().withMicrotaskQueue(true).build();
  auto runtime = facebook::hermes::makeHermesRuntime(config);
  jsi::Runtime &rt = *runtime;
  Timers timers;
  auto global = rt.global();

  global.setProperty(rt, "print", hostFunction(rt, "print", [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
    for (size_t i = 0; i < count; i++) std::cout << (i ? " " : "") << args[i].toString(rt).utf8(rt);
    std::cout << std::endl;
    return jsi::Value::undefined();
  }));
  global.setProperty(rt, "queueMicrotask", hostFunction(rt, "queueMicrotask", [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t) {
    rt.queueMicrotask(args[0].asObject(rt).asFunction(rt));
    return jsi::Value::undefined();
  }));
  global.setProperty(rt, "setTimeout", hostFunction(rt, "setTimeout", [&timers](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
    return jsi::Value(timers.add(rt, args, count, false));
  }));
  global.setProperty(rt, "setInterval", hostFunction(rt, "setInterval", [&timers](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
    return jsi::Value(timers.add(rt, args, count, true));
  }));
  auto clear = [&timers](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
    if (count > 0 && args[0].isNumber()) timers.timers.erase((int)args[0].getNumber());
    return jsi::Value::undefined();
  };
  global.setProperty(rt, "clearTimeout", hostFunction(rt, "clearTimeout", clear));
  global.setProperty(rt, "clearInterval", hostFunction(rt, "clearInterval", clear));

  jsi::Object crypto(rt);
  crypto.setProperty(rt, "getRandomValues", hostFunction(rt, "getRandomValues", [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t) {
    auto array = args[0].asObject(rt);
    auto buffer = array.getProperty(rt, "buffer").asObject(rt).getArrayBuffer(rt);
    auto offset = (size_t)array.getProperty(rt, "byteOffset").getNumber();
    auto length = (size_t)array.getProperty(rt, "byteLength").getNumber();
    arc4random_buf(buffer.data(rt) + offset, length);
    return jsi::Value(rt, args[0]);
  }));
  crypto.setProperty(rt, "randomUUID", hostFunction(rt, "randomUUID", [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *, size_t) {
    unsigned char b[16];
    arc4random_buf(b, sizeof b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    char id[37];
    snprintf(id, sizeof id, "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x", b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]);
    return jsi::Value(jsi::String::createFromAscii(rt, id));
  }));
  global.setProperty(rt, "crypto", crypto);

  try {
    // React Native's own JavaScript asks for native modules, of which this host has none, and its performance is native.
    rt.evaluateJavaScript(std::make_shared<jsi::StringBuffer>(
                              "globalThis.RN$Bridgeless = true; globalThis.__turboModuleProxy = () => null; "
                              "globalThis.nativeModuleProxy = {}; globalThis.performance = { now: () => Date.now() };"),
                          "host");
    rt.evaluateJavaScript(std::make_shared<jsi::StringBuffer>(source.str()), argv[1]);
    rt.drainMicrotasks();
    while (timers.runNext(rt)) rt.drainMicrotasks();
  } catch (const jsi::JSError &error) {
    std::cerr << error.getMessage() << "\n" << error.getStack() << std::endl;
    return 1;
  }
  // A script that stalls leaves nothing to run, so only one that says how it finished passes.
  auto code = global.getProperty(rt, "__exitCode");
  if (!code.isNumber()) {
    std::cerr << "The script stopped without setting __exitCode." << std::endl;
    return 1;
  }
  return (int)code.getNumber();
}
