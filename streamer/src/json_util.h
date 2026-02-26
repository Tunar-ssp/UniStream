#pragma once
/**
 * Minimal JSON helper for UniStream signaling protocol.
 * Supports only what we need: parse/build flat JSON objects with string values.
 * No external dependencies.
 */

#include <string>
#include <unordered_map>
#include <sstream>
#include <stdexcept>

class SimpleJson {
public:
    std::unordered_map<std::string, std::string> data;

    SimpleJson() = default;

    // Set a string value
    SimpleJson& set(const std::string& key, const std::string& value) {
        data[key] = value;
        return *this;
    }

    // Get a string value with default
    std::string get(const std::string& key, const std::string& def = "") const {
        auto it = data.find(key);
        return it != data.end() ? it->second : def;
    }

    bool has(const std::string& key) const {
        return data.find(key) != data.end();
    }

    // Serialize to JSON string
    std::string dump() const {
        std::ostringstream ss;
        ss << "{";
        bool first = true;
        for (auto& [k, v] : data) {
            if (!first) ss << ",";
            first = false;
            ss << "\"" << escape(k) << "\":\"" << escape(v) << "\"";
        }
        ss << "}";
        return ss.str();
    }

    // Serialize with nested JSON object for "data" field
    std::string dumpWithNestedData(const std::string& nested_json) const {
        std::ostringstream ss;
        ss << "{";
        bool first = true;
        for (auto& [k, v] : data) {
            if (!first) ss << ",";
            first = false;
            if (k == "_nested_data_") {
                ss << "\"data\":" << nested_json;
            } else {
                ss << "\"" << escape(k) << "\":\"" << escape(v) << "\"";
            }
        }
        ss << "}";
        return ss.str();
    }

    // Build JSON with a raw (non-string) value for a key
    static std::string buildWithRaw(
        const std::vector<std::pair<std::string,std::string>>& str_fields,
        const std::string& raw_key = "",
        const std::string& raw_value = "")
    {
        std::ostringstream ss;
        ss << "{";
        bool first = true;
        for (auto& [k, v] : str_fields) {
            if (!first) ss << ",";
            first = false;
            ss << "\"" << escape(k) << "\":\"" << escape(v) << "\"";
        }
        if (!raw_key.empty()) {
            if (!first) ss << ",";
            ss << "\"" << escape(raw_key) << "\":" << raw_value;
        }
        ss << "}";
        return ss.str();
    }

    // Parse a JSON string (flat object with string values)
    static SimpleJson parse(const std::string& json) {
        SimpleJson result;
        size_t i = 0;
        skipWhitespace(json, i);
        if (i >= json.size() || json[i] != '{') return result;
        i++; // skip {

        while (i < json.size()) {
            skipWhitespace(json, i);
            if (i >= json.size() || json[i] == '}') break;
            if (json[i] == ',') { i++; continue; }

            // Parse key
            std::string key = parseString(json, i);
            skipWhitespace(json, i);
            if (i >= json.size() || json[i] != ':') break;
            i++; // skip :
            skipWhitespace(json, i);

            // Parse value — could be string, number, object, etc.
            if (i < json.size() && json[i] == '"') {
                result.data[key] = parseString(json, i);
            } else if (i < json.size() && json[i] == '{') {
                // Nested object — capture as raw string
                result.data[key] = captureObject(json, i);
            } else {
                // Other value (number, bool, null) — capture as raw
                size_t start = i;
                while (i < json.size() && json[i] != ',' && json[i] != '}') i++;
                std::string raw = json.substr(start, i - start);
                // Trim whitespace
                while (!raw.empty() && (raw.back() == ' ' || raw.back() == '\n' || raw.back() == '\r' || raw.back() == '\t'))
                    raw.pop_back();
                result.data[key] = raw;
            }
        }

        return result;
    }

private:
    static std::string escape(const std::string& s) {
        std::string out;
        out.reserve(s.size());
        for (char c : s) {
            switch (c) {
                case '"':  out += "\\\""; break;
                case '\\': out += "\\\\"; break;
                case '\n': out += "\\n"; break;
                case '\r': out += "\\r"; break;
                case '\t': out += "\\t"; break;
                default:   out += c;
            }
        }
        return out;
    }

    static void skipWhitespace(const std::string& s, size_t& i) {
        while (i < s.size() && (s[i] == ' ' || s[i] == '\n' || s[i] == '\r' || s[i] == '\t'))
            i++;
    }

    static std::string parseString(const std::string& s, size_t& i) {
        if (i >= s.size() || s[i] != '"') return "";
        i++; // skip opening "
        std::string result;
        while (i < s.size() && s[i] != '"') {
            if (s[i] == '\\' && i + 1 < s.size()) {
                i++;
                switch (s[i]) {
                    case '"':  result += '"'; break;
                    case '\\': result += '\\'; break;
                    case 'n':  result += '\n'; break;
                    case 'r':  result += '\r'; break;
                    case 't':  result += '\t'; break;
                    default:   result += s[i]; break;
                }
            } else {
                result += s[i];
            }
            i++;
        }
        if (i < s.size()) i++; // skip closing "
        return result;
    }

    static std::string captureObject(const std::string& s, size_t& i) {
        if (i >= s.size() || s[i] != '{') return "{}";
        size_t start = i;
        int depth = 0;
        bool in_string = false;
        while (i < s.size()) {
            if (s[i] == '"' && (i == 0 || s[i-1] != '\\')) in_string = !in_string;
            if (!in_string) {
                if (s[i] == '{') depth++;
                else if (s[i] == '}') { depth--; if (depth == 0) { i++; break; } }
            }
            i++;
        }
        return s.substr(start, i - start);
    }
};
