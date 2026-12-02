#include "pcre.h"

#include <cstring>

int main()
{
	const char* error = nullptr;
	int error_offset = 0;
	pcre* pattern = pcre_compile("([^:]+):\\s*Test", PCRE_CASELESS, &error, &error_offset, nullptr);
	if (pattern == nullptr || error != nullptr)
		return 1;

	const char* subject = "Alice: test";
	int offsets[30] = {};
	const int count = pcre_exec(pattern, nullptr, subject, static_cast<int>(std::strlen(subject)), 0, 0, offsets, 30);
	char capture[32] = {};
	const int copied = pcre_copy_substring(subject, offsets, count, 1, capture, sizeof(capture));
	pcre_free(pattern);
	if (count != 2 || copied != 5 || std::strcmp(capture, "Alice") != 0)
		return 2;

	error = nullptr;
	pattern = pcre_compile("(", 0, &error, &error_offset, nullptr);
	if (pattern != nullptr || error == nullptr || error_offset != 1)
		return 3;

	return 0;
}
