CXX ?= g++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wno-unused-variable
UNAME_S := $(shell uname -s)
ifeq ($(UNAME_S),Darwin)
LDLIBS ?= -pthread
else
LDLIBS ?= -ldl -pthread
endif

all: bambu_agent bambu_preview

bambu_agent: bambu_agent.cpp dl_compat.h json_fields.h third_party/bambustudio/bambu_networking.hpp
	$(CXX) $(CXXFLAGS) -o $@ bambu_agent.cpp $(LDLIBS)

bambu_preview: bambu_preview.cpp dl_compat.h
	$(CXX) $(CXXFLAGS) -o $@ bambu_preview.cpp $(LDLIBS)

clean:
	rm -f bambu_agent bambu_preview
.PHONY: all clean
