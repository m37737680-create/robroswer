#include "pcre.h"

#include <algorithm>
#include <climits>
#include <cstdio>
#include <cstring>
#include <new>

namespace {

thread_local char compile_error[256];

}

extern "C" pcre* pcre_compile(const char* pattern, int options, const char** error, int* error_offset, const unsigned char* tables)
{
	(void)tables;

	if (error != nullptr)
		*error = nullptr;
	if (error_offset != nullptr)
		*error_offset = 0;

	uint32_t pcre2_options = 0;
	if ((options & PCRE_CASELESS) != 0)
		pcre2_options |= PCRE2_CASELESS;

	int error_code = 0;
	PCRE2_SIZE offset = 0;
	pcre2_code* compiled = pcre2_compile(
		reinterpret_cast<PCRE2_SPTR>(pattern),
		PCRE2_ZERO_TERMINATED,
		pcre2_options,
		&error_code,
		&offset,
		nullptr
	);
	if (compiled == nullptr) {
		if (error != nullptr) {
			if (pcre2_get_error_message(error_code, reinterpret_cast<PCRE2_UCHAR*>(compile_error), sizeof(compile_error)) < 0)
				std::snprintf(compile_error, sizeof(compile_error), "PCRE2 compilation error %d", error_code);
			*error = compile_error;
		}
		if (error_offset != nullptr)
			*error_offset = static_cast<int>(std::min<PCRE2_SIZE>(offset, INT_MAX));
		return nullptr;
	}

	pcre* result = new (std::nothrow) pcre{compiled};
	if (result == nullptr)
		pcre2_code_free(compiled);
	return result;
}

extern "C" pcre_extra* pcre_study(const pcre* code, int options, const char** error)
{
	(void)code;
	(void)options;
	if (error != nullptr)
		*error = nullptr;
	return nullptr;
}

extern "C" int pcre_exec(const pcre* code, const pcre_extra* extra, const char* subject, int length, int start_offset, int options, int* offsets, int offset_count)
{
	(void)extra;
	(void)options;

	if (code == nullptr || code->code == nullptr || subject == nullptr || offsets == nullptr || length < 0 || start_offset < 0 || start_offset > length)
		return PCRE2_ERROR_BADOPTION;

	const uint32_t capture_count = offset_count > 0 ? static_cast<uint32_t>(offset_count / 3) : 0;
	if (capture_count == 0)
		return PCRE2_ERROR_BADOPTION;

	pcre2_match_data* match_data = pcre2_match_data_create(capture_count, nullptr);
	if (match_data == nullptr)
		return PCRE2_ERROR_NOMEMORY;

	const int result = pcre2_match(
		code->code,
		reinterpret_cast<PCRE2_SPTR>(subject),
		static_cast<PCRE2_SIZE>(length),
		static_cast<PCRE2_SIZE>(start_offset),
		0,
		match_data,
		nullptr
	);
	if (result >= 0) {
		PCRE2_SIZE* vector = pcre2_get_ovector_pointer(match_data);
		const uint32_t available = pcre2_get_ovector_count(match_data);
		for (uint32_t i = 0; i < capture_count; i++) {
			for (uint32_t part = 0; part < 2; part++) {
				const PCRE2_SIZE value = i < available ? vector[2 * i + part] : PCRE2_UNSET;
				offsets[2 * i + part] = value == PCRE2_UNSET || value > INT_MAX ? -1 : static_cast<int>(value);
			}
		}
	}

	pcre2_match_data_free(match_data);
	return result == 0 ? static_cast<int>(capture_count) : result;
}

extern "C" int pcre_copy_substring(const char* subject, const int* offsets, int count, int string_number, char* buffer, int buffer_length)
{
	if (buffer == nullptr || buffer_length <= 0)
		return PCRE2_ERROR_BADOPTION;
	buffer[0] = '\0';

	if (subject == nullptr || offsets == nullptr || string_number < 0 || string_number >= count)
		return PCRE2_ERROR_NOSUBSTRING;

	const int start = offsets[2 * string_number];
	const int end = offsets[2 * string_number + 1];
	if (start < 0 || end < start)
		return PCRE2_ERROR_NOSUBSTRING;

	const size_t length = std::min(static_cast<size_t>(end - start), static_cast<size_t>(buffer_length - 1));
	std::memcpy(buffer, subject + start, length);
	buffer[length] = '\0';
	return static_cast<int>(length);
}

extern "C" void pcre_free(void* code)
{
	if (code == nullptr)
		return;

	pcre* compiled = static_cast<pcre*>(code);
	pcre2_code_free(compiled->code);
	delete compiled;
}
